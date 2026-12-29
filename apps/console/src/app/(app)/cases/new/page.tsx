import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Card, Empty, inputClass, labelClass, PageHeader, secondaryButtonClass } from "@/components/ui";
import { load, type AgentProfile, type Contact360, type ContactListItem, type Lookups, type Paged } from "@/lib/api";
import { deviceName, fullName, SEVERITY } from "@/lib/format";
import { createCase } from "../../actions";

export const metadata = { title: "New case · Casper Reverie Magician" };

/**
 * Two steps on one URL: without ?contactId, find the customer; with it, fill in the case.
 * No client-side JavaScript needed for either step.
 */
export default async function NewCasePage({ searchParams }: { searchParams: Promise<{ contactId?: string; q?: string }> }) {
  const { contactId, q = "" } = await searchParams;
  return contactId ? <CaseForm contactId={contactId} /> : <PickContact q={q} />;
}

async function PickContact({ q }: { q: string }) {
  const results = q.trim() ? await load<Paged<ContactListItem>>(`/contacts?${new URLSearchParams({ q })}`) : null;
  return (
    <div className="max-w-3xl">
      <PageHeader title="New case" subtitle="Step 1 of 2: who is the case for?" />
      <Card>
        <form className="flex gap-2">
          <input
            name="q"
            type="search"
            autoFocus
            defaultValue={q}
            placeholder="Search by name, email or phone"
            aria-label="Search contacts"
            className={`${inputClass} mt-0`}
          />
          <button type="submit" className={secondaryButtonClass}>
            Search
          </button>
        </form>
        {results && (
          <div className="mt-4">
            {results.items.length === 0 ? (
              <Empty>No contacts match “{q}”.</Empty>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {results.items.map((c) => (
                  <li key={c.id}>
                    <Link
                      href={`/cases/new?contactId=${c.id}`}
                      className="flex items-center justify-between gap-2 rounded-md px-2 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <span>
                        <span className="font-medium">{fullName(c)}</span>
                        <span className="ml-2 text-sm text-slate-500">{c.email}</span>
                      </span>
                      <span className="text-sm text-blue-700 dark:text-blue-400">Select →</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <p className="mt-4 border-t border-slate-100 pt-4 text-sm text-slate-500 dark:border-slate-800">
          New customer?{" "}
          <Link href="/contacts/new?then=case" className="text-blue-700 underline dark:text-blue-400">
            Create a contact first
          </Link>
        </p>
      </Card>
    </div>
  );
}

async function CaseForm({ contactId }: { contactId: string }) {
  const [contact, lookups, me] = await Promise.all([
    load<Contact360>(`/contacts/${contactId}`),
    load<Lookups>("/lookups"),
    load<AgentProfile>("/auth/me"),
  ]);
  const canAssignOthers = me.role === "LEAD" || me.role === "ADMIN";
  const assignable = canAssignOthers ? lookups.agents : lookups.agents.filter((a) => a.id === me.id);

  return (
    <div className="max-w-3xl">
      <PageHeader title="New case" subtitle="Step 2 of 2: describe the issue." />
      <Card>
        <div className="mb-5 flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 text-sm dark:bg-slate-800/50">
          <span>
            For <Link href={`/contacts/${contact.id}`} className="font-medium hover:underline">{fullName(contact)}</Link>
            <span className="text-slate-500"> · {contact.email}</span>
          </span>
          <Link href="/cases/new" className="text-blue-700 hover:underline dark:text-blue-400">
            Change
          </Link>
        </div>

        <ActionForm action={createCase} className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="contactId" value={contact.id} />
          <label className={`${labelClass} sm:col-span-2`}>
            Subject
            <input name="subject" required minLength={3} maxLength={200} className={inputClass} placeholder="e.g. Wi-Fi drops every evening" />
          </label>
          <label className={`${labelClass} sm:col-span-2`}>
            Description
            <textarea name="description" rows={5} maxLength={10000} className={inputClass} placeholder="What's happening, when it started, what's been tried" />
          </label>
          <label className={labelClass}>
            Severity
            <select name="severity" defaultValue="P3" className={inputClass}>
              {Object.entries(SEVERITY).map(([value, s]) => (
                <option key={value} value={value}>{s.label}</option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Category
            <select name="categoryId" defaultValue="" className={inputClass}>
              <option value="">Not set</option>
              {lookups.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.skill.name})
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Device
            <select name="deviceId" defaultValue="" className={inputClass}>
              <option value="">None</option>
              {contact.devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {deviceName(d)}
                  {d.serialNumber ? ` · ${d.serialNumber}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Assign to
            <select name="ownerId" defaultValue="" className={inputClass}>
              <option value="">Leave unassigned</option>
              {assignable.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id === me.id ? `Me (${a.name})` : a.name}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Queue
            <select name="queueId" defaultValue="" className={inputClass}>
              <option value="">None</option>
              {lookups.queues.map((q) => (
                <option key={q.id} value={q.id}>{q.name}</option>
              ))}
            </select>
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <SubmitButton pendingText="Creating…">Create case</SubmitButton>
            <Link href={`/contacts/${contact.id}`} className={secondaryButtonClass}>
              Cancel
            </Link>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}
