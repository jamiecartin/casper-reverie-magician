import { Injectable, Logger } from "@nestjs/common";
import { OPEN_STATUSES } from "../cases/case-rules.js";
import { RealtimeService } from "../chat/realtime.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma.service.js";
import { matchesRule, pick, weightsFrom, type Candidate } from "./scoring.js";

export interface RouteResult {
  caseId: string;
  assignedTo: { id: string; name: string } | null;
  queue: { id: string; name: string } | null;
  reason?: string;
}

/**
 * Finds the best online agent for an unowned case (see scoring.ts for the rules).
 *
 * Steps: category → required skill; admin routing rules (lowest priority number first) can
 * choose a queue, a different skill, or a specific agent; then the best eligible agent is picked.
 * With no one eligible the case waits in its queue and is routed again when an agent comes online
 * or frees up (routeBacklog).
 *
 * Each organization's routing runs under a Postgres advisory lock, so two cases arriving at once
 * can't both see the same agent as having room.
 */
@Injectable()
export class RoutingService {
  private readonly logger = new Logger(RoutingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Route one case. Never throws. Does nothing if it's closed, already has an owner, or the AI
   * assistant still has the chat (unless `widen` is set, because a target was missed).
   */
  async route(organizationId: string, caseId: string, opts: { widen?: boolean } = {}): Promise<RouteResult | null> {
    try {
      return await this.routeOrThrow(organizationId, caseId, opts);
    } catch (err) {
      this.logger.error(`Routing case ${caseId} failed`, err as Error);
      return null;
    }
  }

  /** Try to place waiting cases (most urgent first), e.g. after an agent comes online. */
  async routeBacklog(organizationId: string, limit = 200): Promise<RouteResult[]> {
    const waiting = await this.prisma.case.findMany({
      where: { organizationId, ownerId: null, status: { in: OPEN_STATUSES } },
      orderBy: [{ severity: "asc" }, { createdAt: "asc" }],
      take: limit,
      select: { id: true },
    });
    const results: RouteResult[] = [];
    for (const c of waiting) {
      const r = await this.route(organizationId, c.id);
      if (r?.assignedTo) results.push(r);
    }
    return results;
  }

  private async routeOrThrow(organizationId: string, caseId: string, opts: { widen?: boolean }): Promise<RouteResult | null> {
    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`route:${organizationId}`}))`;

        const c = await tx.case.findFirst({
          where: { id: caseId, organizationId },
          select: {
            id: true,
            caseNumber: true,
            subject: true,
            status: true,
            severity: true,
            source: true,
            ownerId: true,
            queueId: true,
            categoryId: true,
            category: { select: { skillId: true } },
            contact: { select: { account: { select: { tier: true } } } },
            organization: { select: { routingWeights: true } },
            conversation: { select: { status: true } },
          },
        });
        if (!c || c.ownerId || !OPEN_STATUSES.includes(c.status)) return null;
        if (c.conversation?.status === "BOT" && !opts.widen) return null;

        // 1. Skill from the category, then routing rules.
        let skillId: string | null = c.category?.skillId ?? null;
        let queueId: string | null = c.queueId;
        let directAgentId: string | null = null;
        const rules = await tx.routingRule.findMany({ where: { organizationId, enabled: true }, orderBy: { priority: "asc" } });
        const ctx = { accountTier: c.contact.account?.tier ?? null, severity: c.severity, categoryId: c.categoryId, source: c.source };
        for (const rule of rules) {
          if (!matchesRule(rule.conditions, ctx)) continue;
          if (rule.action === "QUEUE" && rule.queueId) queueId = rule.queueId;
          if (rule.action === "SKILL" && rule.targetId) skillId = rule.targetId;
          if (rule.action === "AGENT" && rule.targetId) directAgentId = rule.targetId;
          break; // first matching rule wins
        }
        if (!queueId && skillId) {
          queueId = (await tx.queue.findFirst({ where: { organizationId, skillId }, select: { id: true } }))?.id ?? null;
        }
        const skill = skillId ? await tx.skill.findUnique({ where: { id: skillId }, select: { name: true } }) : null;

        // 2. Online agents with the skill (or any skill, for uncategorized cases) and their load.
        const agents = await tx.agent.findMany({
          where: {
            organizationId,
            status: "ONLINE",
            ...(directAgentId ? { id: directAgentId } : {}),
            skills: skillId ? { some: { skillId, level: { gte: 1 } } } : { some: { level: { gte: 1 } } },
          },
          select: {
            id: true,
            name: true,
            maxConcurrentCases: true,
            lastAssignedAt: true,
            skills: { select: { skillId: true, level: true } },
            _count: { select: { ownedCases: { where: { status: { in: OPEN_STATUSES } } } } },
          },
        });
        const candidates: Candidate[] = agents.map((a) => ({
          id: a.id,
          name: a.name,
          level: skillId ? (a.skills.find((s) => s.skillId === skillId)?.level ?? 0) : Math.max(0, ...a.skills.map((s) => s.level)),
          open: a._count.ownedCases,
          max: a.maxConcurrentCases,
          lastAssignedAt: a.lastAssignedAt,
        }));

        // 3. Pick, or leave it waiting in the queue.
        const best = pick(candidates, c.severity, weightsFrom(c.organization.routingWeights), { widen: opts.widen, skillName: skill?.name });
        const queue = queueId ? await tx.queue.findUnique({ where: { id: queueId }, select: { id: true, name: true } }) : null;

        if (!best) {
          if (queueId !== c.queueId) {
            await tx.case.update({ where: { id: c.id }, data: { queueId } });
            await tx.caseActivity.create({
              data: {
                organizationId,
                caseId: c.id,
                type: "ASSIGNMENT",
                body: `No agent available; waiting in ${queue?.name ?? "the queue"}.`,
                data: { via: "routing", queue: queue?.name ?? null },
              },
            });
          }
          return { caseId: c.id, caseNumber: c.caseNumber, subject: c.subject, assignedTo: null, queue };
        }

        const now = new Date();
        await tx.case.update({
          where: { id: c.id },
          data: { ownerId: best.agent.id, queueId, ...(c.status === "NEW" || c.status === "REOPENED" ? { status: "ASSIGNED" } : {}) },
        });
        await tx.agent.update({ where: { id: best.agent.id }, data: { lastAssignedAt: now } });
        await tx.caseActivity.create({
          data: {
            organizationId,
            caseId: c.id,
            type: "ASSIGNMENT",
            data: { from: null, to: best.agent.name, fromId: null, toId: best.agent.id, reason: best.reason, via: "routing" },
          },
        });
        if (c.status === "NEW" || c.status === "REOPENED") {
          await tx.caseActivity.create({
            data: { organizationId, caseId: c.id, type: "STATUS_CHANGE", data: { from: c.status, to: "ASSIGNED", via: "routing" } },
          });
        }
        return {
          caseId: c.id,
          caseNumber: c.caseNumber,
          subject: c.subject,
          assignedTo: { id: best.agent.id, name: best.agent.name },
          queue,
          reason: best.reason,
        };
      },
      { timeout: 15_000 },
    );

    if (!result) return null;
    if (result.assignedTo) {
      await this.notifications.notify({
        organizationId,
        agentIds: [result.assignedTo.id],
        type: "CASE_ASSIGNED",
        caseId: result.caseId,
        title: `${result.caseNumber} assigned to you`,
        body: `${result.subject} (${result.reason})`,
      });
    }
    this.realtime.toOrgAgents(organizationId, "team", { caseId: result.caseId, event: result.assignedTo ? "assigned" : "queued" });
    const { caseNumber: _n, subject: _s, ...out } = result;
    return out;
  }
}
