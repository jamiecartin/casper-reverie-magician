import { Injectable, Logger } from "@nestjs/common";
import type { Prisma } from "./generated/prisma/client.js";
import { PrismaService } from "./prisma.service.js";

export interface AuditEntry {
  organizationId?: string | null;
  actorId?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  metadata?: Prisma.InputJsonValue;
  ip?: string;
}

/** Writes to the append-only audit log. Never updates or deletes rows. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: { ...entry, metadata: entry.metadata ?? {} } });
    } catch (err) {
      // An audit failure must not break the user's request, but it must be visible.
      this.logger.error(`Failed to write audit entry ${entry.action}`, err as Error);
    }
  }
}
