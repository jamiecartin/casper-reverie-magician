import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsIn, IsInt, IsOptional, IsUUID, Max, Min, ValidateNested } from "class-validator";
import { AiAgentService } from "../ai/ai-agent.service.js";
import { AuthGuard, Roles, type JwtPayload } from "../auth/auth.guard.js";
import { OPEN_STATUSES } from "../cases/case-rules.js";
import { CurrentAgent } from "../common/current-agent.js";
import { AgentStatus, Severity } from "../generated/prisma/enums.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma.service.js";
import { PresenceService } from "./presence.service.js";
import { RoutingService } from "./routing.service.js";
import { SlaService } from "./sla.service.js";

class StatusDto {
  @IsIn(["ONLINE", "AWAY", "OFFLINE"]) status: AgentStatus;
}

class SkillLevelDto {
  @IsUUID() skillId: string;
  /** 0 removes the skill. */
  @IsInt() @Min(0) @Max(5) level: number;
}

class UpdateAgentDto {
  @IsOptional() @IsInt() @Min(1) @Max(100) maxConcurrentCases?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => SkillLevelDto) skills?: SkillLevelDto[];
}

class SlaPolicyDto {
  @IsEnum(Severity) severity: Severity;
  @IsInt() @Min(1) @Max(60 * 24 * 30) firstResponseMinutes: number;
  @IsInt() @Min(1) @Max(60 * 24 * 90) resolutionMinutes: number;
}

class SlaDto {
  @IsArray() @ArrayMaxSize(4) @ValidateNested({ each: true }) @Type(() => SlaPolicyDto) policies: SlaPolicyDto[];
}

class AiSettingsDto {
  @IsBoolean() enabled: boolean;
}

class ReadDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID("all", { each: true }) ids?: string[];
}

/** Presence and notifications for every agent; the team board for leads; settings for admins. */
@Controller()
@UseGuards(AuthGuard)
export class TeamController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly presence: PresenceService,
    private readonly routing: RoutingService,
    private readonly sla: SlaService,
    private readonly notifications: NotificationsService,
    private readonly ai: AiAgentService,
  ) {}

  // ---------- Every agent ----------

  @Patch("me/status")
  myStatus(@CurrentAgent() agent: JwtPayload, @Body() dto: StatusDto) {
    return this.presence.setStatus(agent.org, agent.sub, dto.status, agent.sub);
  }

  @Get("notifications")
  listNotifications(@CurrentAgent() agent: JwtPayload) {
    return this.notifications.list(agent.sub, agent.org);
  }

  @Post("notifications/read")
  @HttpCode(200)
  readNotifications(@CurrentAgent() agent: JwtPayload, @Body() dto: ReadDto) {
    return this.notifications.markRead(agent.sub, agent.org, dto.ids);
  }

  // ---------- Leads and admins: team board ----------

  @Get("team")
  @Roles("LEAD", "ADMIN")
  async board(@CurrentAgent() agent: JwtPayload) {
    const org = agent.org;
    const soon = new Date(Date.now() + 60 * 60_000);
    const [agents, queues, waiting, atRisk] = await Promise.all([
      this.prisma.agent.findMany({
        where: { organizationId: org },
        orderBy: [{ status: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          role: true,
          status: true,
          statusChangedAt: true,
          maxConcurrentCases: true,
          lastAssignedAt: true,
          skills: { select: { level: true, skill: { select: { id: true, name: true } } }, orderBy: { level: "desc" } },
          _count: { select: { ownedCases: { where: { status: { in: OPEN_STATUSES } } } } },
        },
      }),
      this.prisma.queue.findMany({ where: { organizationId: org }, orderBy: { name: "asc" }, select: { id: true, name: true, skill: { select: { name: true } } } }),
      this.prisma.case.groupBy({
        by: ["queueId"],
        // A chat the AI assistant is handling isn't waiting for anyone yet.
        where: { organizationId: org, ownerId: null, status: { in: OPEN_STATUSES }, NOT: { conversation: { status: "BOT" } } },
        _count: { _all: true },
        _min: { createdAt: true },
      }),
      this.prisma.case.findMany({
        where: {
          organizationId: org,
          status: { in: OPEN_STATUSES },
          OR: [{ firstRespondedAt: null, firstResponseDueAt: { lte: soon } }, { dueAt: { lte: soon } }],
        },
        orderBy: [{ firstResponseDueAt: { sort: "asc", nulls: "last" } }, { dueAt: { sort: "asc", nulls: "last" } }],
        take: 25,
        select: {
          id: true,
          caseNumber: true,
          subject: true,
          severity: true,
          status: true,
          firstResponseDueAt: true,
          firstRespondedAt: true,
          dueAt: true,
          owner: { select: { id: true, name: true } },
          queue: { select: { name: true } },
        },
      }),
    ]);
    const byQueue = new Map(waiting.map((w) => [w.queueId, w]));
    return {
      agents: agents.map(({ _count, skills, ...a }) => ({
        ...a,
        openCases: _count.ownedCases,
        skills: skills.map((s) => ({ id: s.skill.id, name: s.skill.name, level: s.level })),
      })),
      queues: [
        ...queues.map((q) => ({ id: q.id, name: q.name, skill: q.skill?.name ?? null, waiting: byQueue.get(q.id)?._count._all ?? 0, oldest: byQueue.get(q.id)?._min.createdAt ?? null })),
        ...(byQueue.get(null) ? [{ id: null, name: "No queue", skill: null, waiting: byQueue.get(null)!._count._all, oldest: byQueue.get(null)!._min.createdAt }] : []),
      ],
      atRisk,
    };
  }

  @Patch("team/agents/:id/status")
  @Roles("LEAD", "ADMIN")
  agentStatus(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string, @Body() dto: StatusDto) {
    return this.presence.setStatus(agent.org, id, dto.status, agent.sub);
  }

  // ---------- Admins: routing settings ----------

  @Get("admin/routing")
  @Roles("ADMIN")
  async settings(@CurrentAgent() agent: JwtPayload) {
    const [agents, skills, sla, org] = await Promise.all([
      this.prisma.agent.findMany({
        where: { organizationId: agent.org },
        orderBy: { name: "asc" },
        select: { id: true, name: true, role: true, maxConcurrentCases: true, skills: { select: { skillId: true, level: true } } },
      }),
      this.prisma.skill.findMany({ where: { organizationId: agent.org }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
      this.prisma.slaPolicy.findMany({ where: { organizationId: agent.org }, orderBy: { severity: "asc" } }),
      this.prisma.organization.findUniqueOrThrow({ where: { id: agent.org }, select: { aiEnabled: true } }),
    ]);
    return { agents, skills, sla, ai: { ...this.ai.status(), enabled: org.aiEnabled } };
  }

  @Patch("admin/agents/:id")
  @Roles("ADMIN")
  async updateAgent(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string, @Body() dto: UpdateAgentDto) {
    const target = await this.prisma.agent.findFirst({ where: { id, organizationId: agent.org }, select: { id: true } });
    if (!target) throw new NotFoundException("Agent not found");
    if (dto.skills?.length) {
      const valid = await this.prisma.skill.count({ where: { organizationId: agent.org, id: { in: dto.skills.map((s) => s.skillId) } } });
      if (valid !== new Set(dto.skills.map((s) => s.skillId)).size) throw new BadRequestException("Skill not found");
    }
    await this.prisma.$transaction(async (tx) => {
      if (dto.maxConcurrentCases) await tx.agent.update({ where: { id }, data: { maxConcurrentCases: dto.maxConcurrentCases } });
      for (const s of dto.skills ?? []) {
        if (s.level === 0) await tx.agentSkill.deleteMany({ where: { agentId: id, skillId: s.skillId } });
        else
          await tx.agentSkill.upsert({
            where: { agentId_skillId: { agentId: id, skillId: s.skillId } },
            create: { agentId: id, skillId: s.skillId, level: s.level },
            update: { level: s.level },
          });
      }
    });
    await this.routing.routeBacklog(agent.org); // more capacity or skill may place waiting cases
    return { id, updated: true };
  }

  @Put("admin/sla")
  @Roles("ADMIN")
  async updateSla(@CurrentAgent() agent: JwtPayload, @Body() dto: SlaDto) {
    for (const p of dto.policies) {
      await this.prisma.slaPolicy.upsert({
        where: { organizationId_severity: { organizationId: agent.org, severity: p.severity } },
        create: { organizationId: agent.org, ...p },
        update: { firstResponseMinutes: p.firstResponseMinutes, resolutionMinutes: p.resolutionMinutes },
      });
    }
    return this.prisma.slaPolicy.findMany({ where: { organizationId: agent.org }, orderBy: { severity: "asc" } });
  }

  /** Turn the AI assistant on or off for this organization's chats. */
  @Put("admin/ai")
  @Roles("ADMIN")
  async updateAi(@CurrentAgent() agent: JwtPayload, @Body() dto: AiSettingsDto) {
    await this.prisma.organization.update({ where: { id: agent.org }, data: { aiEnabled: dto.enabled } });
    return { ...this.ai.status(), enabled: dto.enabled };
  }

  /**
   * Run the SLA check now instead of waiting for the next sweep. The sweep covers every
   * organization, so only whether it ran is returned, not counts.
   */
  @Post("admin/sla/sweep")
  @HttpCode(200)
  @Roles("ADMIN")
  async sweep() {
    return { ran: (await this.sla.sweep()) !== null };
  }
}
