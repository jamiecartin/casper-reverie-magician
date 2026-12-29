import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Empty, inputClass, PageHeader, secondaryButtonClass } from "@/components/ui";
import { load, type AgentProfile, type RoutingSettings } from "@/lib/api";
import { SEVERITY } from "@/lib/format";
import { updateAgentRouting, updateAiEnabled, updateSla } from "../actions";

export const metadata = { title: "Settings · Casper Reverie Magician" };

const hours = (m: number) => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} h` : `${(m / 60).toFixed(1)} h`);

export default async function SettingsPage() {
  const me = await load<AgentProfile>("/auth/me");
  if (me.role !== "ADMIN") return <Empty>Settings are for admins.</Empty>;
  const s = await load<RoutingSettings>("/admin/routing");

  return (
    <>
      <PageHeader title="Settings" subtitle="Routing: who can take which cases, how many at once, and how fast they must be answered." />

      <Card title="AI assistant" className="mb-6">
        {s.ai.configured ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="text-sm">
              <p>
                {s.ai.enabled ? "On" : "Off"}: new chats{" "}
                {s.ai.enabled ? "are answered by the assistant first, which hands off to a person when needed." : "go straight to people."}
              </p>
              <p className="mt-1 text-slate-500">
                {s.ai.provider === "anthropic" ? `Model: ${s.ai.model}` : "Test script (AI_PROVIDER=scripted). Not for real customers."}
              </p>
            </div>
            <ActionForm action={updateAiEnabled} className="flex items-center gap-2">
              <input type="hidden" name="enabled" value={s.ai.enabled ? "false" : "true"} />
              <SubmitButton className={secondaryButtonClass}>{s.ai.enabled ? "Turn off" : "Turn on"}</SubmitButton>
            </ActionForm>
          </div>
        ) : (
          <p className="text-sm text-slate-500">
            No AI provider is configured, so chats go straight to people. To turn the assistant on, set ANTHROPIC_API_KEY (or AI_PROVIDER)
            in the API&apos;s environment and restart it.
          </p>
        )}
      </Card>

      <Card title="Agents, skills and capacity" className="overflow-x-auto">
        <p className="mb-4 text-sm text-slate-500">
          Skill levels run from 1 (new) to 5 (expert); P1 cases need level 4 or higher. Agents with no skills don&apos;t receive routed
          cases. Saving routes any waiting cases that now fit.
        </p>
        <div className="min-w-[640px] space-y-2">
          <div className="grid gap-2 px-1 text-xs font-medium text-slate-500 uppercase" style={{ gridTemplateColumns: `180px 90px repeat(${s.skills.length}, minmax(70px, 1fr)) 80px` }}>
            <span>Agent</span>
            <span>Max cases</span>
            {s.skills.map((k) => (
              <span key={k.id}>{k.name}</span>
            ))}
            <span />
          </div>
          {s.agents.map((a) => (
            <ActionForm
              key={a.id}
              action={updateAgentRouting}
              className="rounded-lg px-1 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/40"
            >
              <input type="hidden" name="agentId" value={a.id} />
              <div className="grid items-center gap-2" style={{ gridTemplateColumns: `180px 90px repeat(${s.skills.length}, minmax(70px, 1fr)) 80px` }}>
                <span className="truncate text-sm font-medium" title={a.name}>
                  {a.name}
                </span>
                <input
                  name="maxConcurrentCases"
                  type="number"
                  min={1}
                  max={100}
                  defaultValue={a.maxConcurrentCases}
                  aria-label={`Max cases for ${a.name}`}
                  className={`${inputClass} mt-0`}
                />
                {s.skills.map((k) => (
                  <select
                    key={k.id}
                    name={`skill:${k.id}`}
                    defaultValue={a.skills.find((x) => x.skillId === k.id)?.level ?? 0}
                    aria-label={`${k.name} level for ${a.name}`}
                    className={`${inputClass} mt-0`}
                  >
                    <option value={0}>—</option>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                ))}
                <SubmitButton className={secondaryButtonClass}>Save</SubmitButton>
              </div>
            </ActionForm>
          ))}
        </div>
      </Card>

      <Card title="SLA targets" className="mt-6">
        <p className="mb-4 text-sm text-slate-500">
          In minutes. Leads are warned at 75% of a target; when it&apos;s missed they&apos;re alerted and unassigned cases are offered to any online
          agent with the skill at level 3+. Changes apply to new cases and to severity changes.
        </p>
        <ActionForm action={updateSla} className="space-y-3">
          <div className="grid max-w-xl grid-cols-[120px_1fr_1fr] gap-3 text-xs font-medium text-slate-500 uppercase">
            <span>Severity</span>
            <span>First response</span>
            <span>Resolution</span>
          </div>
          {s.sla.map((p) => (
            <div key={p.severity} className="grid max-w-xl grid-cols-[120px_1fr_1fr] items-center gap-3">
              <span className="text-sm font-medium">{SEVERITY[p.severity].label}</span>
              <label className="text-xs text-slate-500">
                <input
                  name={`${p.severity}:first`}
                  type="number"
                  min={1}
                  required
                  defaultValue={p.firstResponseMinutes}
                  aria-label={`${p.severity} first response minutes`}
                  className={`${inputClass} mt-0`}
                />
                now {hours(p.firstResponseMinutes)}
              </label>
              <label className="text-xs text-slate-500">
                <input
                  name={`${p.severity}:resolve`}
                  type="number"
                  min={1}
                  required
                  defaultValue={p.resolutionMinutes}
                  aria-label={`${p.severity} resolution minutes`}
                  className={`${inputClass} mt-0`}
                />
                now {hours(p.resolutionMinutes)}
              </label>
            </div>
          ))}
          <SubmitButton>Save SLA targets</SubmitButton>
        </ActionForm>
      </Card>
    </>
  );
}
