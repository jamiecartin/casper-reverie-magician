import { Injectable } from "@nestjs/common";
import { RealtimeService } from "../chat/realtime.service.js";
import type { NotificationType } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma.service.js";

export interface NewNotification {
  organizationId: string;
  agentIds: string[];
  type: NotificationType;
  caseId?: string;
  title: string;
  body?: string;
}

/** Stores alerts for agents and pushes them live to every tab the agent has open. */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

  async notify(n: NewNotification) {
    const agentIds = [...new Set(n.agentIds)];
    if (!agentIds.length) return;
    const created = await this.prisma.notification.createManyAndReturn({
      data: agentIds.map((agentId) => ({
        organizationId: n.organizationId,
        agentId,
        type: n.type,
        caseId: n.caseId,
        title: n.title,
        body: n.body,
      })),
    });
    for (const row of created) this.realtime.toAgent(row.agentId, "notification", row);
  }

  /** Leads of the organization; admins if it has no leads. */
  async leadIds(organizationId: string): Promise<string[]> {
    const leads = await this.prisma.agent.findMany({ where: { organizationId, role: "LEAD" }, select: { id: true } });
    if (leads.length) return leads.map((a) => a.id);
    const admins = await this.prisma.agent.findMany({ where: { organizationId, role: "ADMIN" }, select: { id: true } });
    return admins.map((a) => a.id);
  }

  async list(agentId: string, organizationId: string) {
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { agentId, organizationId },
        orderBy: { createdAt: "desc" },
        take: 30,
        include: { case: { select: { id: true, caseNumber: true, subject: true } } },
      }),
      this.prisma.notification.count({ where: { agentId, organizationId, readAt: null } }),
    ]);
    return { items, unread };
  }

  /** Marks some (or all, with no ids) of the agent's notifications read. */
  async markRead(agentId: string, organizationId: string, ids?: string[]) {
    await this.prisma.notification.updateMany({
      where: { agentId, organizationId, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) },
      data: { readAt: new Date() },
    });
    return { unread: await this.prisma.notification.count({ where: { agentId, organizationId, readAt: null } }) };
  }
}
