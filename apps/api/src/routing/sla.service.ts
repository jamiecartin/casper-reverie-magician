import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { RealtimeService } from "../chat/realtime.service.js";
import { NotificationsService } from "../notifications/notifications.service.js";
import { PrismaService } from "../prisma.service.js";
import { RoutingService } from "./routing.service.js";

type Kind = "firstWarn" | "firstBreach" | "resolveWarn" | "resolveBreach";
interface Due {
  id: string;
  organization_id: string;
  case_number: string;
  subject: string;
  owner_id: string | null;
  due: Date;
}

const FLAG: Record<Kind, "firstResponseWarnedAt" | "firstResponseBreachedAt" | "resolutionWarnedAt" | "resolutionBreachedAt"> = {
  firstWarn: "firstResponseWarnedAt",
  firstBreach: "firstResponseBreachedAt",
  resolveWarn: "resolutionWarnedAt",
  resolveBreach: "resolutionBreachedAt",
};

/**
 * Checks SLA deadlines every SLA_SWEEP_SECONDS (default 30; 0 turns it off).
 *
 * - 75% of a target used: warn the team leads (and the owner).
 * - Target missed: alert leads and owner; an unassigned case is routed with a widened search
 *   (level 3+, capacity ignored).
 *
 * Each alert fires once per case (flags on the case). A transaction-level Postgres advisory lock
 * means only one API instance sweeps at a time, so alerts aren't doubled with several replicas.
 */
@Injectable()
export class SlaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SlaService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly routing: RoutingService,
    private readonly realtime: RealtimeService,
  ) {}

  onModuleInit() {
    const seconds = Number(process.env.SLA_SWEEP_SECONDS ?? 30);
    if (seconds > 0) this.timer = setInterval(() => void this.sweep().catch((e) => this.logger.error("SLA sweep failed", e)), seconds * 1000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** One pass. Returns how many alerts of each kind were raised (null if another instance is sweeping). */
  async sweep(): Promise<Record<Kind, number> | null> {
    if (this.running) return null;
    this.running = true;
    try {
      const found = await this.prisma.$transaction(
        async (tx) => {
          const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext('sla-sweep')) AS locked`;
          if (!locked) return null;
          // Timestamps are stored as UTC without a time zone; compare in UTC.
          const open = `status::text IN ('NEW','ASSIGNED','IN_PROGRESS','WAITING_ON_CUSTOMER','REOPENED')`;
          const now = `(now() AT TIME ZONE 'UTC')`;
          const q = (where: string, due: string) =>
            tx.$queryRawUnsafe<Due[]>(
              `SELECT id, organization_id, case_number, subject, owner_id, ${due} AS due FROM cases WHERE ${open} AND ${where} LIMIT 200`,
            );
          const out = {
            firstWarn: await q(
              `first_responded_at IS NULL AND first_response_warned_at IS NULL AND first_response_due_at IS NOT NULL
               AND ${now} >= response_clock_from + (first_response_due_at - response_clock_from) * 0.75 AND ${now} < first_response_due_at`,
              "first_response_due_at",
            ),
            firstBreach: await q(
              `first_responded_at IS NULL AND first_response_breached_at IS NULL AND first_response_due_at <= ${now}`,
              "first_response_due_at",
            ),
            resolveWarn: await q(
              `resolved_at IS NULL AND resolution_warned_at IS NULL AND due_at IS NOT NULL
               AND ${now} >= created_at + (due_at - created_at) * 0.75 AND ${now} < due_at`,
              "due_at",
            ),
            resolveBreach: await q(`resolved_at IS NULL AND resolution_breached_at IS NULL AND due_at <= ${now}`, "due_at"),
          } satisfies Record<Kind, Due[]>;
          const stamp = new Date();
          for (const kind of Object.keys(out) as Kind[]) {
            const ids = out[kind].map((r) => r.id);
            if (ids.length) await tx.case.updateMany({ where: { id: { in: ids } }, data: { [FLAG[kind]]: stamp } });
          }
          return out;
        },
        { timeout: 30_000 },
      );
      if (!found) return null;

      for (const kind of Object.keys(found) as Kind[]) for (const row of found[kind]) await this.alert(kind, row);
      const counts = Object.fromEntries((Object.keys(found) as Kind[]).map((k) => [k, found[k].length])) as Record<Kind, number>;
      if (Object.values(counts).some(Boolean)) this.logger.log(`SLA alerts: ${JSON.stringify(counts)}`);
      return counts;
    } finally {
      this.running = false;
    }
  }

  private async alert(kind: Kind, row: Due) {
    const org = row.organization_id;
    const breach = kind === "firstBreach" || kind === "resolveBreach";
    const what = kind.startsWith("first") ? "First response" : "Resolution";
    const minutes = Math.max(0, Math.round((new Date(row.due).getTime() - Date.now()) / 60_000));
    const title = breach ? `${row.case_number}: ${what.toLowerCase()} target missed` : `${row.case_number}: ${what.toLowerCase()} due in ${minutes} min`;
    const note = breach
      ? `${what} target missed. Team leads alerted${row.owner_id ? " and the owner" : "; offering the case more widely"}.`
      : `${what} target 75% used. Team leads alerted.`;

    await this.prisma.caseActivity.create({
      data: { organizationId: org, caseId: row.id, type: "SLA_ALERT", body: note, data: { kind, due: new Date(row.due).toISOString() } },
    });
    const recipients = [...(await this.notifications.leadIds(org)), ...(row.owner_id ? [row.owner_id] : [])];
    await this.notifications.notify({
      organizationId: org,
      agentIds: recipients,
      type: breach ? "SLA_BREACHED" : "SLA_WARNING",
      caseId: row.id,
      title,
      body: row.subject,
    });
    if (breach && !row.owner_id) await this.routing.route(org, row.id, { widen: true });
    this.realtime.toOrgAgents(org, "team", { caseId: row.id, event: kind });
  }
}
