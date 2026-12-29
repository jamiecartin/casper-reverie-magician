import Link from "next/link";
import { cache } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Timeline } from "@/components/activity";
import { Badge, Card, Due, Field, inputClass, labelClass, secondaryButtonClass, SeverityBadge, StatusBadge } from "@/components/ui";
import { load, type AgentProfile, type CaseDetail, type Lookups } from "@/lib/api";
import { DEVICE_SOURCE, DEVICE_TYPES, dateTime, deviceName, fullName, isOpen, relative, SEVERITY, STATUS } from "@/lib/format";
import { addNote, updateCase } from "../../actions";
import { LiveChat } from "./live-chat";

// One API call (and one audit entry) per view, shared by the title and the page.
const getCase = cache((id: string) => load<CaseDetail>(`/cases/${id}`));

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const c = await getCase((await params).id);
  return { title: `${c.caseNumber} ${c.subject} · Casper Reverie Magician` };
}

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [c, lookups, me] = await Promise.all([getCase(id), load<Lookups>("/lookups"), load<AgentProfile>("/auth/me")]);

  const open = isOpen(c.status);
  const isLead = me.role === "LEAD" || me.role === "ADMIN";
  const statusOptions = [c.status, ...c.allowedStatuses];
  // Mirrors the API rule: leads assign anyone; agents take unowned cases or hand back their own.
  const ownerOptions = isLead
    ? lookups.agents
    : lookups.agents.filter((a) => a.id === c.owner?.id || (!c.owner && a.id === me.id));
  const canChangeOwner = isLead || !c.owner || c.owner.id === me.id;

  return (
    <>
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-mono text-sm text-slate-500">{c.caseNumber}</p>
          <h1 className="mt-0.5 text-2xl font-semibold">{c.subject}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <StatusBadge status={c.status} />
            <SeverityBadge severity={c.severity} />
            {c.category && <Badge className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{c.category.name}</Badge>}
            <span className="text-slate-500">
              for{" "}
              <Link href={`/contacts/${c.contact.id}`} className="font-medium text-slate-700 hover:underline dark:text-slate-200">
                {fullName(c.contact)}
              </Link>{" "}
              · opened {relative(c.createdAt)} via {c.source.toLowerCase()}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!c.owner && open && (
            <ActionForm action={updateCase} className="contents">
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="ownerId" value={me.id} />
              <SubmitButton pendingText="Taking…">Take case</SubmitButton>
            </ActionForm>
          )}
          {c.allowedStatuses.includes("RESOLVED") && (
            <ActionForm action={updateCase} className="contents">
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="status" value="RESOLVED" />
              <SubmitButton className={secondaryButtonClass} pendingText="Resolving…">Mark resolved</SubmitButton>
            </ActionForm>
          )}
          {c.allowedStatuses.includes("REOPENED") && (
            <ActionForm action={updateCase} className="contents">
              <input type="hidden" name="id" value={c.id} />
              <input type="hidden" name="status" value="REOPENED" />
              <SubmitButton className={secondaryButtonClass} pendingText="Reopening…">Reopen</SubmitButton>
            </ActionForm>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_1fr_280px]">
        {/* Left: case fields */}
        <aside className="space-y-6">
          <Card title="Details">
            {/* Keyed on updatedAt: a refresh (e.g. after joining a chat) must not leave stale values
                in these fields, or Save would undo the change. */}
            <ActionForm key={c.updatedAt} action={updateCase} className="space-y-3">
              <input type="hidden" name="id" value={c.id} />
              <label className={labelClass}>
                Status
                <select name="status" defaultValue={c.status} className={inputClass}>
                  {statusOptions.map((s) => (
                    <option key={s} value={s}>{STATUS[s].label}</option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Severity
                <select name="severity" defaultValue={c.severity} className={inputClass}>
                  {Object.entries(SEVERITY).map(([v, s]) => (
                    <option key={v} value={v}>{s.label}</option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Owner
                <select name="ownerId" defaultValue={c.owner?.id ?? ""} disabled={!canChangeOwner} className={`${inputClass} disabled:opacity-60`}>
                  <option value="">Unassigned</option>
                  {ownerOptions.map((a) => (
                    <option key={a.id} value={a.id}>{a.id === me.id ? `Me (${a.name})` : a.name}</option>
                  ))}
                </select>
                {!canChangeOwner && <span className="mt-1 block text-xs font-normal text-slate-500">Only a lead can reassign this case.</span>}
              </label>
              <label className={labelClass}>
                Category
                <select name="categoryId" defaultValue={c.category?.id ?? ""} className={inputClass}>
                  <option value="">Not set</option>
                  {lookups.categories.map((k) => (
                    <option key={k.id} value={k.id}>{k.name}</option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Queue
                <select name="queueId" defaultValue={c.queue?.id ?? ""} className={inputClass}>
                  <option value="">None</option>
                  {lookups.queues.map((q) => (
                    <option key={q.id} value={q.id}>{q.name}</option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                Device
                <select name="deviceId" defaultValue={c.device?.id ?? ""} className={inputClass}>
                  <option value="">None</option>
                  {c.contact.devices.map((d) => (
                    <option key={d.id} value={d.id}>{deviceName(d)}</option>
                  ))}
                </select>
              </label>
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
          </Card>
          <Card title="Service level">
            <dl className="space-y-3">
              <Field label="First response">
                {c.firstRespondedAt ? `Responded ${relative(c.firstRespondedAt)}` : <Due at={c.firstResponseDueAt} done={!open} />}
              </Field>
              <Field label="Resolution">
                {c.resolvedAt ? `Resolved ${dateTime(c.resolvedAt)}` : <Due at={c.dueAt} done={!open} />}
              </Field>
            </dl>
          </Card>
        </aside>

        {/* Middle: description, chat, timeline. First on a phone, where the columns stack. */}
        <div className="order-first min-w-0 space-y-6 lg:order-none">
          {c.description && (
            <Card title="Description">
              <p className="text-sm whitespace-pre-wrap">{c.description}</p>
            </Card>
          )}

          {c.conversation && (
            <LiveChat
              conversationId={c.conversation.id}
              initialStatus={c.conversation.status}
              verified={c.conversation.verified}
              customerName={fullName(c.contact)}
              canHandle={isLead || !c.owner || c.owner.id === me.id}
              initialMessages={c.conversation.messages.map((m) => ({
                id: m.id,
                conversationId: c.conversation!.id,
                senderType: m.senderType,
                body: m.body,
                createdAt: m.createdAt,
                agentName: m.agent?.name.split(" ")[0] ?? null,
              }))}
            />
          )}

          <Card title="Timeline">
            <Timeline items={c.activities} />
            <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
              <ActionForm action={addNote} resetOnSuccess className="space-y-2">
                <input type="hidden" name="id" value={c.id} />
                <label className="sr-only" htmlFor="note-body">Add a note</label>
                <textarea id="note-body" name="body" required rows={3} maxLength={10000} placeholder="Add an internal note…" className={inputClass} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                    <input type="checkbox" name="visibility" value="public" className="rounded" />
                    Visible to customer
                    <span className="text-xs text-slate-400">(sent into the chat if it&apos;s open; counts as first response)</span>
                  </label>
                  <SubmitButton pendingText="Adding…">Add note</SubmitButton>
                </div>
              </ActionForm>
            </div>
          </Card>
        </div>

        {/* Right: customer and device */}
        <aside className="space-y-6">
          <Card
            title="Customer"
            action={
              // Plain link: opens the full profile page. The name below opens the side panel.
              <a href={`/contacts/${c.contact.id}`} className="text-sm text-blue-700 hover:underline dark:text-blue-400">
                Full profile →
              </a>
            }
          >
            <Link href={`/contacts/${c.contact.id}`} className="font-medium hover:underline">{fullName(c.contact)}</Link>
            {c.contact.tags.map((t) => (
              <Badge key={t} className="ml-2 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{t}</Badge>
            ))}
            <dl className="mt-3 space-y-3">
              <Field label="Email">{c.contact.email}</Field>
              <Field label="Phone">{c.contact.phones[0]}</Field>
              <Field label="Account">{c.contact.account && `${c.contact.account.name}${c.contact.account.tier ? ` · ${c.contact.account.tier}` : ""}`}</Field>
              <Field label="Time zone">{c.contact.timezone}</Field>
              <Field label="Cases">
                <Link href={`/contacts/${c.contact.id}`} className="hover:underline">{c.contact._count.cases} total</Link>
              </Field>
            </dl>
          </Card>
          {c.device && (
            <Card title="Device">
              <p className="font-medium">{deviceName(c.device)}</p>
              <p className="text-xs text-slate-500">{DEVICE_TYPES[c.device.type]} · {DEVICE_SOURCE[c.device.source]}</p>
              <dl className="mt-3 space-y-3">
                <Field label="OS">{[c.device.osName, c.device.osVersion].filter(Boolean).join(" ")}</Field>
                <Field label="Serial">{c.device.serialNumber && <span className="font-mono">{c.device.serialNumber}</span>}</Field>
                <Field label="App version">{c.device.appVersion}</Field>
              </dl>
            </Card>
          )}
        </aside>
      </div>
    </>
  );
}
