import Link from "next/link";
import { cache } from "react";
import { describe } from "@/components/activity";
import { Drawer } from "@/components/drawer";
import { Badge, buttonClass, Due, Field, secondaryButtonClass, SeverityBadge, StatusBadge } from "@/components/ui";
import { load, type Contact360 } from "@/lib/api";
import { DEVICE_TYPES, deviceName, fullName, isOpen, relative } from "@/lib/format";

/**
 * Contact 360 in a side panel. Shown when an agent follows a contact link from a case page
 * (Next.js intercepting route); loading /contacts/[id] directly still shows the full page.
 */
// One API call (and one audit entry) per open, shared by the title and the panel.
const getContact = cache((id: string) => load<Contact360>(`/contacts/${id}`));

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const c = await getContact((await params).id);
  return { title: `${fullName(c)} · Casper Reverie Magician` };
}

export default async function ContactPanel({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await getContact(id);
  const openCases = c.cases.filter((k) => isOpen(k.status));
  const pastCases = c.cases.filter((k) => !isOpen(k.status));
  const location = [c.city, c.region, c.country].filter(Boolean).join(", ");

  return (
    <Drawer title="Customer profile">
      <div className="flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-blue-100 font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
          {c.firstName[0]}
          {c.lastName[0]}
        </div>
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            {fullName(c)}
            {c.tags.map((t) => (
              <Badge key={t} className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">{t}</Badge>
            ))}
          </h2>
          <p className="text-sm text-slate-500">
            {c.account ? `${c.account.name}${c.account.tier ? ` (${c.account.tier})` : ""}` : "Individual"}
            {location && ` · ${location}`}
          </p>
        </div>
      </div>

      <div className="mt-4 flex gap-2">
        {/* A plain link (full page load) so it isn't intercepted back into this panel. */}
        <a href={`/contacts/${c.id}`} className={secondaryButtonClass}>Open full profile</a>
        <Link href={`/cases/new?contactId=${c.id}`} className={buttonClass}>New case</Link>
      </div>

      <dl className="mt-5 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-center dark:bg-slate-800/50">
        <div>
          <dt className="text-xs text-slate-500">Open cases</dt>
          <dd className="text-lg font-semibold">{c.stats.openCases}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">All cases</dt>
          <dd className="text-lg font-semibold">{c.stats.totalCases}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Last contact</dt>
          <dd className="mt-1 text-sm font-medium">{c.stats.lastContactAt ? relative(c.stats.lastContactAt) : "Never"}</dd>
        </div>
      </dl>

      <Section title="Contact information">
        <dl className="grid grid-cols-2 gap-3">
          <Field label="Email">
            <a href={`mailto:${c.email}`} className="break-all text-blue-700 hover:underline dark:text-blue-400">{c.email}</a>
          </Field>
          <Field label="Phone">{c.phones.join(", ")}</Field>
          <Field label="Time zone">{c.timezone}</Field>
          <Field label="Preferred channel">{c.preferredChannel}</Field>
        </dl>
      </Section>

      <Section title={`Open cases (${openCases.length})`}>
        {openCases.length === 0 ? (
          <p className="text-sm text-slate-500">None open.</p>
        ) : (
          <ul className="space-y-2">
            {openCases.map((k) => (
              <li key={k.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <Link href={`/cases/${k.id}`} className="font-medium text-blue-700 hover:underline dark:text-blue-400">{k.subject}</Link>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-slate-500">{k.caseNumber}</span>
                  <StatusBadge status={k.status} />
                  <SeverityBadge severity={k.severity} />
                  <span className="text-slate-500">{k.owner?.name ?? "Unassigned"}</span>
                  <Due at={k.dueAt} done={false} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {pastCases.length > 0 && (
        <Section title={`Past cases (${pastCases.length})`}>
          <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
            {pastCases.slice(0, 5).map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-2 py-2">
                <Link href={`/cases/${k.id}`} className="truncate hover:underline">{k.subject}</Link>
                <span className="shrink-0 text-xs text-slate-500">{relative(k.resolvedAt ?? k.createdAt)}</span>
              </li>
            ))}
          </ul>
          {pastCases.length > 5 && (
            <a href={`/contacts/${c.id}`} className="mt-1 inline-block text-xs text-blue-700 hover:underline dark:text-blue-400">
              All {pastCases.length} on the full profile
            </a>
          )}
        </Section>
      )}

      <Section title={`Devices (${c.devices.length})`}>
        {c.devices.length === 0 ? (
          <p className="text-sm text-slate-500">No devices on file.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {c.devices.map((d) => (
              <li key={d.id} className="flex justify-between gap-2">
                <span>
                  <span className="font-medium">{deviceName(d)}</span>
                  <span className="text-slate-500"> · {DEVICE_TYPES[d.type]}{d.osName ? ` · ${[d.osName, d.osVersion].filter(Boolean).join(" ")}` : ""}</span>
                </span>
                {d.serialNumber && <span className="font-mono text-xs text-slate-500">{d.serialNumber}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>

      {c.activity.length > 0 && (
        <Section title="Recent activity">
          <ul className="space-y-1.5 text-sm">
            {c.activity.slice(0, 6).map((a) => (
              <li key={a.id} className="flex justify-between gap-3">
                <span className="text-slate-700 dark:text-slate-300">
                  {describe(a)} <span className="font-mono text-xs text-slate-500">{a.case.caseNumber}</span>
                </span>
                <span className="shrink-0 text-xs text-slate-500">{relative(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </Drawer>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">{title}</h3>
      {children}
    </section>
  );
}
