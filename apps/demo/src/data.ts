import type { Severity } from "../../api/src/generated/prisma/enums.js";

export type Skill = "Billing" | "Hardware" | "Networking" | "Software" | "Accounts";

export interface Teammate {
  id: string;
  name: string;
  skills: Partial<Record<Skill, number>>;
  online: boolean;
  open: number;
  max: number;
  lastAssignedAt: Date | null;
}

/** The same made-up team and settings that `npm run db:seed` puts in the full app. */
export const team = (): Teammate[] => [
  { id: "lee", name: "Lee Lead", skills: { Networking: 5, Hardware: 4, Billing: 3 }, online: true, open: 6, max: 8, lastAssignedAt: null },
  { id: "sam", name: "Sam Rivera", skills: { Billing: 5, Accounts: 3 }, online: true, open: 3, max: 8, lastAssignedAt: null },
  { id: "priya", name: "Priya Shah", skills: { Networking: 4, Hardware: 3 }, online: true, open: 1, max: 8, lastAssignedAt: null },
  { id: "jordan", name: "Jordan Kim", skills: { Software: 5, Accounts: 4 }, online: true, open: 2, max: 8, lastAssignedAt: null },
  { id: "casey", name: "Casey Nguyen", skills: { Hardware: 2, Software: 2, Billing: 1 }, online: true, open: 0, max: 8, lastAssignedAt: null },
];

export const CATEGORY_SKILL: Record<string, Skill> = {
  "Billing question": "Billing",
  "Refund request": "Billing",
  "Device not working": "Hardware",
  "Wi-Fi or connection drops": "Networking",
  "App crash or bug": "Software",
  "Login or password problem": "Accounts",
};

export const SLA: Record<Severity, { firstResponseMinutes: number; resolutionMinutes: number }> = {
  P1: { firstResponseMinutes: 15, resolutionMinutes: 4 * 60 },
  P2: { firstResponseMinutes: 60, resolutionMinutes: 8 * 60 },
  P3: { firstResponseMinutes: 4 * 60, resolutionMinutes: 3 * 8 * 60 },
  P4: { firstResponseMinutes: 8 * 60, resolutionMinutes: 5 * 8 * 60 },
};

export const EXAMPLE = { name: "Maria Lopez", email: "maria.lopez@example.net", message: "My router is completely down" };
