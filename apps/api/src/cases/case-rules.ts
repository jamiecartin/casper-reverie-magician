import type { CaseStatus, Role } from "../generated/prisma/enums.js";

export const OPEN_STATUSES: CaseStatus[] = ["NEW", "ASSIGNED", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "REOPENED"];
export const DONE_STATUSES: CaseStatus[] = ["RESOLVED", "CLOSED"];

/** Allowed status changes. A closed case must be reopened before work continues. */
const TRANSITIONS: Record<CaseStatus, CaseStatus[]> = {
  NEW: ["ASSIGNED", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"],
  ASSIGNED: ["NEW", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"],
  IN_PROGRESS: ["ASSIGNED", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"],
  WAITING_ON_CUSTOMER: ["IN_PROGRESS", "RESOLVED", "CLOSED"],
  RESOLVED: ["CLOSED", "REOPENED"],
  CLOSED: ["REOPENED"],
  REOPENED: ["ASSIGNED", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"],
};

export const canTransition = (from: CaseStatus, to: CaseStatus) => from === to || TRANSITIONS[from].includes(to);
export const allowedNext = (from: CaseStatus) => TRANSITIONS[from];

/**
 * Who may set a case's owner. Leads and admins can assign anyone. Agents can take an
 * unassigned case themselves, or hand back (unassign) a case they own.
 */
export function canChangeOwner(opts: {
  role: Role;
  actorId: string;
  currentOwnerId: string | null;
  newOwnerId: string | null;
}): boolean {
  const { role, actorId, currentOwnerId, newOwnerId } = opts;
  if (role === "LEAD" || role === "ADMIN") return true;
  if (newOwnerId === actorId && currentOwnerId === null) return true;
  if (newOwnerId === null && currentOwnerId === actorId) return true;
  return false;
}
