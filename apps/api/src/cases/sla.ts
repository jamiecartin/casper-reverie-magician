import type { Severity } from "../generated/prisma/enums.js";
import type { PrismaService } from "../prisma.service.js";

/**
 * Deadlines from the organization's SLA policy for this severity.
 *
 * The two targets can start at different times. Resolution always counts from when the case was
 * opened. First response counts from when the customer began waiting for a person, which is null
 * while the AI assistant is handling the chat: it answers in seconds, so nobody is late yet.
 */
export async function slaDue(prisma: PrismaService, organizationId: string, severity: Severity, from: { opened: Date; responseClock: Date | null }) {
  const policy = await prisma.slaPolicy.findUnique({
    where: { organizationId_severity: { organizationId, severity } },
  });
  return deadlines(policy, from);
}

export function deadlines(
  policy: { firstResponseMinutes: number; resolutionMinutes: number } | null,
  from: { opened: Date; responseClock: Date | null },
) {
  const after = (start: Date | null, minutes: number) => start && new Date(start.getTime() + minutes * 60_000);
  return {
    firstResponseDueAt: policy ? after(from.responseClock, policy.firstResponseMinutes) : null,
    dueAt: policy ? after(from.opened, policy.resolutionMinutes) : null,
  };
}
