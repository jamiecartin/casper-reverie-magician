import Link from "next/link";
import type { Activity, CaseStatus, Severity } from "@/lib/api";
import { relative, SEVERITY, STATUS } from "@/lib/format";

/** One line describing what happened, e.g. "Lee Lead reassigned from Sam Rivera to Priya Shah". */
export function describe(a: Activity): string {
  const who = a.actor?.name ?? "System";
  const d = a.data ?? {};
  switch (a.type) {
    case "STATUS_CHANGE":
      if (a.body === "Case created") return `${who} created the case`;
      if (d.via === "ai") return `Assistant resolved the case`;
      return `${who} changed status from ${STATUS[d.from as CaseStatus]?.label ?? d.from} to ${STATUS[d.to as CaseStatus]?.label ?? d.to}`;
    case "SEVERITY_CHANGE":
      return `${who} changed severity from ${SEVERITY[d.from as Severity]?.label ?? d.from} to ${SEVERITY[d.to as Severity]?.label ?? d.to}`;
    case "ASSIGNMENT":
      if (d.via === "routing") return d.to ? `Routed to ${d.to} (${d.reason})` : `Waiting for an agent${d.queue ? ` in ${d.queue}` : ""}`;
      if (!d.to) return `${who} unassigned ${d.from ?? "the case"}`;
      if (a.actor?.id && a.actor.id === d.toId) return d.from ? `${who} took the case from ${d.from}` : `${who} took the case`;
      if (!d.from) return d.reason ? `Assigned to ${d.to} (${d.reason})` : `${who} assigned to ${d.to}`;
      return `${who} reassigned from ${d.from} to ${d.to}`;
    case "AI_SUMMARY":
      return "Assistant handed off to a person";
    case "AI_ACTION":
      return "Assistant action";
    case "NOTE":
      return a.isInternal ? `${who} added an internal note` : `${who} replied to the customer`;
    case "MESSAGE":
      return `${who} sent a message`;
    case "SLA_ALERT":
      return String(d.kind ?? "").endsWith("Breach") ? "SLA target missed" : "SLA warning";
  }
}

const DOT: Record<Activity["type"], string> = {
  NOTE: "bg-amber-500",
  STATUS_CHANGE: "bg-blue-500",
  ASSIGNMENT: "bg-violet-500",
  SEVERITY_CHANGE: "bg-red-500",
  AI_SUMMARY: "bg-emerald-500",
  MESSAGE: "bg-slate-400",
  SLA_ALERT: "bg-red-600",
  AI_ACTION: "bg-emerald-400",
};

export function Timeline({
  items,
  showCase = false,
}: {
  items: (Activity & { case?: { id: string; caseNumber: string } })[];
  showCase?: boolean;
}) {
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-5 dark:border-slate-800">
      {items.map((a) => (
        <li key={a.id} className="relative">
          <span className={`absolute top-1.5 -left-[25px] h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-slate-900 ${DOT[a.type]}`} />
          <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-medium">{describe(a)}</span>
            {showCase && a.case && (
              <Link href={`/cases/${a.case.id}`} className="font-mono text-xs text-blue-700 hover:underline dark:text-blue-400">
                {a.case.caseNumber}
              </Link>
            )}
            <time dateTime={a.createdAt} title={a.createdAt} className="text-xs text-slate-500">
              {relative(a.createdAt)}
            </time>
          </div>
          {a.body && a.body !== "Case created" && !(a.type === "ASSIGNMENT" && a.data?.via === "routing") && (
            <p
              className={`mt-1.5 rounded-md px-3 py-2 text-sm whitespace-pre-wrap ${
                a.type === "NOTE" && a.isInternal
                  ? "bg-amber-50 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100"
                  : "bg-slate-50 dark:bg-slate-800/60"
              }`}
            >
              {a.body}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}
