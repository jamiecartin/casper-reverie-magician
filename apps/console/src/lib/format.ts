import type { CaseStatus, Device, DeviceType, Severity } from "./api";

export const SEVERITY: Record<Severity, { label: string; className: string }> = {
  P1: { label: "P1 Critical", className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
  P2: { label: "P2 High", className: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300" },
  P3: { label: "P3 Normal", className: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300" },
  P4: { label: "P4 Low", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
};

export const STATUS: Record<CaseStatus, { label: string; className: string }> = {
  NEW: { label: "New", className: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300" },
  ASSIGNED: { label: "Assigned", className: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  IN_PROGRESS: { label: "In progress", className: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300" },
  WAITING_ON_CUSTOMER: { label: "Waiting on customer", className: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  RESOLVED: { label: "Resolved", className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  CLOSED: { label: "Closed", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  REOPENED: { label: "Reopened", className: "bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-300" },
};

export const OPEN_STATUSES: CaseStatus[] = ["NEW", "ASSIGNED", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "REOPENED"];
export const isOpen = (s: CaseStatus) => OPEN_STATUSES.includes(s);

export const DEVICE_TYPES: Record<DeviceType, string> = {
  PHONE: "Phone",
  TABLET: "Tablet",
  LAPTOP: "Laptop",
  DESKTOP: "Desktop",
  ROUTER: "Router",
  SMART_HOME: "Smart home",
  OTHER: "Other",
};

export const DEVICE_SOURCE: Record<Device["source"], string> = {
  CUSTOMER: "Entered by customer",
  BROWSER: "Captured from browser",
  AGENT: "Added by agent",
  INTEGRATION: "From integration",
};

export const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;

export const deviceName = (d: Pick<Device, "type" | "make" | "model"> & { browser?: string | null }) =>
  [d.make, d.model].filter(Boolean).join(" ") || (d.browser ? `${d.browser} (${DEVICE_TYPES[d.type].toLowerCase()})` : DEVICE_TYPES[d.type]);

/** "in 3 h", "2 d ago", "just now". */
export function relative(iso: string | null, now = Date.now()): string {
  if (!iso) return "—";
  const diff = new Date(iso).getTime() - now;
  const abs = Math.abs(diff);
  const units: [number, string][] = [
    [86_400_000, "d"],
    [3_600_000, "h"],
    [60_000, "min"],
  ];
  for (const [ms, unit] of units) {
    if (abs >= ms) {
      const n = Math.round(abs / ms);
      return diff > 0 ? `in ${n} ${unit}` : `${n} ${unit} ago`;
    }
  }
  return "just now";
}

export const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : "—";

export const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { dateStyle: "medium" }) : "—");

/** SLA state for an open case: overdue, due within an hour, or on track. */
export function slaState(dueIso: string | null, done: boolean): "overdue" | "soon" | "ok" | "none" {
  if (!dueIso || done) return "none";
  const left = new Date(dueIso).getTime() - Date.now();
  if (left < 0) return "overdue";
  if (left < 3_600_000) return "soon";
  return "ok";
}
