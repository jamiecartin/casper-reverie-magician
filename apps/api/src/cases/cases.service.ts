import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "../audit.service.js";
import type { JwtPayload } from "../auth/auth.guard.js";
import { paging } from "../common/current-agent.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { ActivityType, CaseStatus } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma.service.js";
import { ChatService } from "../chat/chat.service.js";
import { RoutingService } from "../routing/routing.service.js";
import { allowedNext, canChangeOwner, canTransition, DONE_STATUSES, OPEN_STATUSES } from "./case-rules.js";
import { slaDue } from "./sla.js";
import type { AddNoteDto, CreateCaseDto, ListCasesQuery, UpdateCaseDto } from "./cases.dto.js";

type Tx = Prisma.TransactionClient;
type NewActivity = { type: ActivityType; body?: string; data?: Prisma.InputJsonValue };

const listSelect = {
  id: true,
  caseNumber: true,
  subject: true,
  status: true,
  severity: true,
  createdAt: true,
  updatedAt: true,
  firstResponseDueAt: true,
  firstRespondedAt: true,
  dueAt: true,
  contact: { select: { id: true, firstName: true, lastName: true, email: true } },
  owner: { select: { id: true, name: true } },
  queue: { select: { id: true, name: true } },
  category: { select: { id: true, name: true } },
} satisfies Prisma.CaseSelect;

/** Cases and their activity timeline. Every query is scoped to the agent's organization. */
@Injectable()
export class CasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly chat: ChatService,
    private readonly routing: RoutingService,
  ) {}

  async list(agent: JwtPayload, query: ListCasesQuery) {
    const p = paging(query.page);
    const where: Prisma.CaseWhereInput = { organizationId: agent.org };
    switch (query.view ?? "mine") {
      case "mine":
        Object.assign(where, { ownerId: agent.sub, status: { in: OPEN_STATUSES } });
        break;
      case "open":
        Object.assign(where, { status: { in: OPEN_STATUSES } });
        break;
      case "unassigned":
        Object.assign(where, { ownerId: null, status: { in: OPEN_STATUSES } });
        break;
    }
    if (query.status) where.status = query.status;
    if (query.severity) where.severity = query.severity;
    if (query.q) {
      where.OR = [
        { caseNumber: { contains: query.q, mode: "insensitive" } },
        { subject: { contains: query.q, mode: "insensitive" } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.case.findMany({
        where,
        // Most urgent first: severity, then the SLA deadline, then oldest.
        orderBy: [{ severity: "asc" }, { firstResponseDueAt: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
        skip: p.skip,
        take: p.take,
        select: listSelect,
      }),
      this.prisma.case.count({ where }),
    ]);
    return { items, page: p.page, pageSize: p.size, total };
  }

  async get(agent: JwtPayload, id: string, ip: string) {
    const found = await this.prisma.case.findFirst({
      where: { id, organizationId: agent.org },
      include: {
        contact: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            phones: true,
            tags: true,
            timezone: true,
            account: { select: { name: true, tier: true } },
            // For the case's device picker.
            devices: { orderBy: { lastSeen: "desc" }, select: { id: true, type: true, make: true, model: true, serialNumber: true, browser: true } },
            _count: { select: { cases: true } },
          },
        },
        device: true,
        owner: { select: { id: true, name: true, email: true } },
        queue: { select: { id: true, name: true } },
        category: { select: { id: true, name: true, skill: { select: { name: true } } } },
        conversation: {
          include: {
            messages: {
              orderBy: { createdAt: "asc" },
              select: { id: true, senderType: true, body: true, createdAt: true, agent: { select: { name: true } } },
            },
          },
        },
        activities: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            type: true,
            body: true,
            data: true,
            isInternal: true,
            createdAt: true,
            actor: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!found) throw new NotFoundException("Case not found");

    await this.audit.record({
      organizationId: agent.org,
      actorId: agent.sub,
      action: "case.view",
      entityType: "case",
      entityId: id,
      ip,
    });
    return { ...found, allowedStatuses: allowedNext(found.status) };
  }

  async create(agent: JwtPayload, dto: CreateCaseDto, ip: string) {
    await this.assertRefs(agent.org, dto.contactId, dto);
    const ownerId = dto.ownerId ?? null;
    if (ownerId && !canChangeOwner({ role: agent.role, actorId: agent.sub, currentOwnerId: null, newOwnerId: ownerId })) {
      throw new ForbiddenException("Only leads and admins can assign a case to someone else");
    }
    const severity = dto.severity ?? "P3";
    // One timestamp for createdAt and the SLA clock, so deadlines are exact offsets from creation.
    const now = new Date();
    const due = await slaDue(this.prisma, agent.org, severity, { opened: now, responseClock: now });

    const created = await this.prisma.$transaction(async (tx) => {
      const c = await tx.case.create({
        data: {
          organizationId: agent.org,
          contactId: dto.contactId,
          subject: dto.subject,
          description: dto.description,
          severity,
          source: "MANUAL",
          status: ownerId ? "ASSIGNED" : "NEW",
          categoryId: dto.categoryId,
          deviceId: dto.deviceId,
          ownerId,
          queueId: dto.queueId,
          responseClockFrom: now,
          firstResponseDueAt: due.firstResponseDueAt,
          dueAt: due.dueAt,
          createdAt: now,
        },
        select: { id: true, caseNumber: true },
      });
      const activities: NewActivity[] = [{ type: "STATUS_CHANGE", body: "Case created", data: { to: "NEW" } }];
      if (ownerId) activities.push(await this.assignmentActivity(tx, null, ownerId));
      await this.addActivities(tx, agent, c.id, activities);
      if (ownerId) await tx.agent.update({ where: { id: ownerId }, data: { lastAssignedAt: now } });
      return c;
    });

    await this.audit.record({
      organizationId: agent.org,
      actorId: agent.sub,
      action: "case.create",
      entityType: "case",
      entityId: created.id,
      metadata: { caseNumber: created.caseNumber },
      ip,
    });
    // Unassigned cases go straight to routing.
    const routed = ownerId ? null : await this.routing.route(agent.org, created.id);
    return { ...created, routedTo: routed?.assignedTo ?? null, queue: routed?.queue ?? null };
  }

  async update(agent: JwtPayload, id: string, dto: UpdateCaseDto, ip: string) {
    const current = await this.prisma.case.findFirst({ where: { id, organizationId: agent.org } });
    if (!current) throw new NotFoundException("Case not found");
    await this.assertRefs(agent.org, current.contactId, dto);

    const data: Prisma.CaseUncheckedUpdateInput = {};
    const activities: NewActivity[] = [];
    const now = new Date();

    if (dto.subject !== undefined && dto.subject !== current.subject) data.subject = dto.subject;
    if (dto.description !== undefined && dto.description !== current.description) data.description = dto.description;
    if (dto.categoryId !== undefined && dto.categoryId !== current.categoryId) data.categoryId = dto.categoryId;
    if (dto.deviceId !== undefined && dto.deviceId !== current.deviceId) data.deviceId = dto.deviceId;
    if (dto.queueId !== undefined && dto.queueId !== current.queueId) data.queueId = dto.queueId;

    // Owner. Assigning a NEW case moves it to ASSIGNED unless the caller also sets a status.
    let status: CaseStatus = dto.status ?? current.status;
    if (dto.ownerId !== undefined && dto.ownerId !== current.ownerId) {
      if (!canChangeOwner({ role: agent.role, actorId: agent.sub, currentOwnerId: current.ownerId, newOwnerId: dto.ownerId })) {
        throw new ForbiddenException("Only leads and admins can reassign this case");
      }
      data.ownerId = dto.ownerId;
      activities.push(await this.assignmentActivity(this.prisma, current.ownerId, dto.ownerId));
      if (dto.ownerId && !dto.status && current.status === "NEW") status = "ASSIGNED";
      if (!dto.ownerId && !dto.status && current.status === "ASSIGNED") status = "NEW";
    }

    // Status.
    if (status !== current.status) {
      if (!canTransition(current.status, status)) {
        throw new BadRequestException(`A ${label(current.status)} case can't move to ${label(status)}`);
      }
      data.status = status;
      if (DONE_STATUSES.includes(status) && !current.resolvedAt) data.resolvedAt = now;
      if (status === "REOPENED") data.resolvedAt = null;
      activities.push({ type: "STATUS_CHANGE", data: { from: current.status, to: status } });
    }

    // Severity changes move the SLA deadlines; the clocks they count from stay the same.
    if (dto.severity && dto.severity !== current.severity) {
      data.severity = dto.severity;
      const due = await slaDue(this.prisma, agent.org, dto.severity, { opened: current.createdAt, responseClock: current.responseClockFrom });
      if (!current.firstRespondedAt) data.firstResponseDueAt = due.firstResponseDueAt;
      data.dueAt = due.dueAt;
      activities.push({ type: "SEVERITY_CHANGE", data: { from: current.severity, to: dto.severity } });
    }

    if (Object.keys(data).length === 0) return { id, changed: false };

    await this.prisma.$transaction(async (tx) => {
      await tx.case.update({ where: { id }, data });
      await this.addActivities(tx, agent, id, activities);
      if (typeof data.ownerId === "string") {
        await tx.agent.update({ where: { id: data.ownerId }, data: { lastAssignedAt: now } });
      }
    });
    await this.audit.record({
      organizationId: agent.org,
      actorId: agent.sub,
      action: "case.update",
      entityType: "case",
      entityId: id,
      metadata: { fields: Object.keys(data) },
      ip,
    });
    // Routing: a case left without an owner (unassigned, reopened, re-categorized) is routed
    // again; an agent freed up (case handed off or finished) may take waiting cases.
    const after = await this.prisma.case.findUniqueOrThrow({ where: { id }, select: { ownerId: true, status: true } });
    if (!after.ownerId && OPEN_STATUSES.includes(after.status)) await this.routing.route(agent.org, id);
    const freedCapacity =
      current.ownerId && OPEN_STATUSES.includes(current.status) && (after.ownerId !== current.ownerId || !OPEN_STATUSES.includes(after.status));
    if (freedCapacity) await this.routing.routeBacklog(agent.org);
    return { id, changed: true };
  }

  async addNote(agent: JwtPayload, id: string, dto: AddNoteDto) {
    const current = await this.prisma.case.findFirst({
      where: { id, organizationId: agent.org },
      select: { id: true, firstRespondedAt: true },
    });
    if (!current) throw new NotFoundException("Case not found");
    const isInternal = dto.isInternal ?? true;

    const note = await this.prisma.$transaction(async (tx) => {
      // A customer-visible reply counts as the first response for SLA purposes.
      if (!isInternal && !current.firstRespondedAt) {
        await tx.case.update({ where: { id }, data: { firstRespondedAt: new Date() } });
      }
      return tx.caseActivity.create({
        data: { organizationId: agent.org, caseId: id, type: "NOTE", body: dto.body, isInternal, actorId: agent.sub },
        select: { id: true, type: true, body: true, isInternal: true, createdAt: true },
      });
    });
    // A customer-visible note goes straight into the case's chat if the customer is still there.
    const deliveredToChat = !isInternal && (await this.chat.deliverNote(agent, id, dto.body));
    return { ...note, deliveredToChat };
  }

  /** Options for case forms: agents, categories and queues in this organization. */
  async lookups(agent: JwtPayload) {
    const [agents, categories, queues] = await Promise.all([
      this.prisma.agent.findMany({
        where: { organizationId: agent.org },
        orderBy: { name: "asc" },
        select: { id: true, name: true, role: true, status: true },
      }),
      this.prisma.category.findMany({
        where: { organizationId: agent.org },
        orderBy: { name: "asc" },
        select: { id: true, name: true, skill: { select: { name: true } } },
      }),
      this.prisma.queue.findMany({ where: { organizationId: agent.org }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    ]);
    return { agents, categories, queues };
  }

  // ---------- helpers ----------

  /** Every referenced record must exist in the same organization, and a device must belong to the case's contact. */
  private async assertRefs(
    organizationId: string,
    contactId: string,
    refs: { categoryId?: string | null; deviceId?: string | null; ownerId?: string | null; queueId?: string | null },
  ) {
    const checks: Promise<void>[] = [
      this.exists(this.prisma.contact.count({ where: { id: contactId, organizationId } }), "Contact"),
    ];
    if (refs.categoryId) checks.push(this.exists(this.prisma.category.count({ where: { id: refs.categoryId, organizationId } }), "Category"));
    if (refs.queueId) checks.push(this.exists(this.prisma.queue.count({ where: { id: refs.queueId, organizationId } }), "Queue"));
    if (refs.ownerId) checks.push(this.exists(this.prisma.agent.count({ where: { id: refs.ownerId, organizationId } }), "Agent"));
    if (refs.deviceId) {
      checks.push(this.exists(this.prisma.device.count({ where: { id: refs.deviceId, organizationId, contactId } }), "Device for this contact"));
    }
    await Promise.all(checks);
  }

  private async exists(count: Promise<number>, what: string) {
    if ((await count) === 0) throw new BadRequestException(`${what} not found`);
  }

  private async assignmentActivity(db: Tx | PrismaService, fromId: string | null, toId: string | null): Promise<NewActivity> {
    const ids = [fromId, toId].filter((x): x is string => !!x);
    const agents = ids.length ? await db.agent.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const name = (agentId: string | null) => agents.find((a) => a.id === agentId)?.name ?? null;
    return { type: "ASSIGNMENT", data: { from: name(fromId), to: name(toId), fromId, toId } };
  }

  private addActivities(tx: Tx, agent: JwtPayload, caseId: string, activities: NewActivity[]) {
    if (!activities.length) return Promise.resolve();
    return tx.caseActivity.createMany({
      data: activities.map((a) => ({ ...a, organizationId: agent.org, caseId, actorId: agent.sub })),
    });
  }
}

const label = (s: CaseStatus) => s.toLowerCase().replace(/_/g, " ");
