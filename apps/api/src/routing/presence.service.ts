import { Injectable, NotFoundException } from "@nestjs/common";
import { AuditService } from "../audit.service.js";
import { RealtimeService } from "../chat/realtime.service.js";
import type { AgentStatus } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma.service.js";
import { RoutingService } from "./routing.service.js";

const AUTO_AWAY_MS = Number(process.env.AUTO_AWAY_MINUTES ?? 5) * 60_000;

/**
 * Agent availability. Only ONLINE agents receive routed cases. Coming online picks up waiting
 * cases. Agents whose console has been closed for AUTO_AWAY_MINUTES (default 5) become AWAY.
 * Socket counts are per API instance; with several replicas, an agent connected to another
 * instance may briefly be marked away until their console reconnects and they set Online again.
 */
@Injectable()
export class PresenceService {
  private readonly sockets = new Map<string, number>();
  private readonly awayTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly routing: RoutingService,
    private readonly realtime: RealtimeService,
    private readonly audit: AuditService,
  ) {}

  async setStatus(organizationId: string, agentId: string, status: AgentStatus, actorId: string) {
    const found = await this.prisma.agent.findFirst({ where: { id: agentId, organizationId }, select: { id: true, status: true } });
    if (!found) throw new NotFoundException("Agent not found");
    if (found.status !== status) {
      await this.prisma.agent.update({ where: { id: agentId }, data: { status, statusChangedAt: new Date() } });
      await this.audit.record({
        organizationId,
        actorId,
        action: "agent.status",
        entityType: "agent",
        entityId: agentId,
        metadata: { from: found.status, to: status },
      });
      this.realtime.toOrgAgents(organizationId, "team", { agentId, event: "status", status });
    }
    const routed = status === "ONLINE" ? await this.routing.routeBacklog(organizationId) : [];
    return { id: agentId, status, routed: routed.length };
  }

  connected(agentId: string) {
    this.sockets.set(agentId, (this.sockets.get(agentId) ?? 0) + 1);
    const t = this.awayTimers.get(agentId);
    if (t) {
      clearTimeout(t);
      this.awayTimers.delete(agentId);
    }
  }

  disconnected(organizationId: string, agentId: string) {
    const left = Math.max(0, (this.sockets.get(agentId) ?? 1) - 1);
    this.sockets.set(agentId, left);
    if (left > 0 || AUTO_AWAY_MS <= 0) return;
    const timer = setTimeout(async () => {
      this.awayTimers.delete(agentId);
      if ((this.sockets.get(agentId) ?? 0) > 0) return;
      const a = await this.prisma.agent.findUnique({ where: { id: agentId }, select: { status: true } });
      if (a?.status === "ONLINE") await this.setStatus(organizationId, agentId, "AWAY", agentId);
    }, AUTO_AWAY_MS);
    timer.unref();
    this.awayTimers.set(agentId, timer);
  }
}
