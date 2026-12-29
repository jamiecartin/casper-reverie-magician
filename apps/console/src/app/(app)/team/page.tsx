import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { LiveRefresh } from "@/components/live-refresh";
import { Badge, Card, Due, Empty, PageHeader, SeverityBadge } from "@/components/ui";
import { load, type AgentProfile, type TeamBoard } from "@/lib/api";
import { relative } from "@/lib/format";
import { setAgentStatus } from "../actions";
import { StatusSelect } from "./status-select";

export const metadata = { title: "Team · Casper Reverie Magician" };

const STATUS_DOT = { ONLINE: "bg-emerald-500", AWAY: "bg-amber-500", OFFLINE: "bg-slate-400" } as const;
const ROLE = { AGENT: "Agent", LEAD: "Lead", ADMIN: "Admin" } as const;

export default async function TeamPage() {
  const me = await load<AgentProfile>("/auth/me");
  if (me.role === "AGENT") return <Empty>The team board is for leads and admins.</Empty>;
  const board = await load<TeamBoard>("/team");
  const online = board.agents.filter((a) => a.status === "ONLINE").length;
  const waiting = board.queues.reduce((n, q) => n + q.waiting, 0);

  return (
    <>
      <LiveRefresh events={["team", "inbox"]} />
      <PageHeader
        title="Team"
        subtitle={`${online} of ${board.agents.length} online · ${waiting} case${waiting === 1 ? "" : "s"} waiting for an owner · ${board.atRisk.length} at risk`}
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Card title="Agents" className="overflow-x-auto p-0! [&>div]:px-5 [&>div]:pt-5">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
              <tr>
                <th className="px-5 py-3 font-medium">Agent</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Load</th>
                <th className="px-5 py-3 font-medium">Skills</th>
                <th className="px-5 py-3 font-medium">Last case</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {board.agents.map((a) => {
                const pct = Math.min(100, Math.round((a.openCases / Math.max(1, a.maxConcurrentCases)) * 100));
                return (
                  <tr key={a.id}>
                    <td className="px-5 py-3">
                      <div className="font-medium">{a.name}</div>
                      <div className="text-xs text-slate-500">{ROLE[a.role]}</div>
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <ActionForm action={setAgentStatus} className="flex items-center gap-2">
                        <input type="hidden" name="agentId" value={a.id} />
                        <span className={`h-2 w-2 rounded-full ${STATUS_DOT[a.status]}`} aria-hidden />
                        <StatusSelect name={a.name} value={a.status} />
                      </ActionForm>
                      {a.statusChangedAt && <div className="mt-0.5 text-xs text-slate-400">since {relative(a.statusChangedAt)}</div>}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800" aria-hidden>
                          <div className={`h-full ${pct >= 100 ? "bg-red-500" : pct >= 75 ? "bg-amber-500" : "bg-blue-600"}`} style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-xs whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-300">
                          {a.openCases} / {a.maxConcurrentCases}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex flex-wrap gap-1">
                        {a.skills.length === 0 && <span className="text-xs text-slate-400">None (not routed)</span>}
                        {a.skills.map((s) => (
                          <Badge key={s.id} className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {s.name} {s.level}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3 text-xs whitespace-nowrap text-slate-500">{a.lastAssignedAt ? relative(a.lastAssignedAt) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>

        <div className="space-y-6">
          <Card title="Waiting for an owner">
            {waiting === 0 ? (
              <p className="text-sm text-slate-500">Every open case has an owner.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {board.queues
                  .filter((q) => q.waiting > 0)
                  .map((q) => (
                    <li key={q.id ?? "none"} className="flex items-center justify-between gap-2">
                      <Link href="/cases?view=unassigned" className="hover:underline">
                        {q.name}
                        {q.skill && <span className="text-slate-400"> · {q.skill}</span>}
                      </Link>
                      <span className="text-right">
                        <span className="font-semibold tabular-nums">{q.waiting}</span>
                        {q.oldest && <span className="block text-xs text-slate-500">oldest {relative(q.oldest)}</span>}
                      </span>
                    </li>
                  ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-slate-500">Waiting cases go to the next agent with the right skill who comes online or frees up.</p>
          </Card>

          <Card title="At risk">
            {board.atRisk.length === 0 ? (
              <p className="text-sm text-slate-500">Nothing due within the hour.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {board.atRisk.map((c) => {
                  const responding = !c.firstRespondedAt && c.firstResponseDueAt;
                  return (
                    <li key={c.id} className="py-2.5">
                      <Link href={`/cases/${c.id}`} className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-400">
                        {c.subject}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono text-slate-500">{c.caseNumber}</span>
                        <SeverityBadge severity={c.severity} />
                        <span className="text-slate-500">{c.owner?.name ?? c.queue?.name ?? "Unassigned"}</span>
                      </div>
                      <div className="mt-1 text-xs">
                        {responding ? "First response: " : "Resolution: "}
                        <Due at={responding ? c.firstResponseDueAt : c.dueAt} done={false} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
