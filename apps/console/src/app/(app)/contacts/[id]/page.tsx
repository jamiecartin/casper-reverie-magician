import Link from "next/link";
import { cache } from "react";
import { Timeline } from "@/components/activity";
import { Badge, buttonClass, Card, Due, Empty, Field, secondaryButtonClass, SeverityBadge, StatusBadge, Tabs } from "@/components/ui";
import { load, type Contact360 } from "@/lib/api";
import { date, DEVICE_SOURCE, DEVICE_TYPES, deviceName, fullName, isOpen, relative } from "@/lib/format";
import { AddDeviceForm } from "./add-device-form";

type Tab = "cases" | "devices" | "conversations" | "activity";
const TABS: Tab[] = ["cases", "devices", "conversations", "activity"];

// One API call (and one audit entry) per page view, shared by the title and the page.
const getContact = cache((id: string) => load<Contact360>(`/contacts/${id}`));

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const c = await getContact(id);
  return { title: `${fullName(c)} · Casper Reverie Magician` };
}

export default async function ContactPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ id }, { tab: rawTab }] = await Promise.all([params, searchParams]);
  const tab: Tab = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : "cases";
  const c = await getContact(id);
  const location = [c.city, c.region, c.country].filter(Boolean).join(", ");
  const address = [c.addressLine1, c.addressLine2, [c.city, c.region, c.postalCode].filter(Boolean).join(" "), c.country]
    .filter(Boolean)
    .join("\n");

  return (
    <>
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-blue-100 text-lg font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
            {c.firstName[0]}
            {c.lastName[0]}
          </div>
          <div>
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
              {fullName(c)}
              {c.tags.map((t) => (
                <Badge key={t} className="bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {t}
                </Badge>
              ))}
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              {c.email}
              {c.account && ` · ${c.account.name}${c.account.tier ? ` (${c.account.tier})` : ""}`}
              {location && ` · ${location}`}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Link href={`/contacts/${c.id}/edit`} className={secondaryButtonClass}>
            Edit
          </Link>
          <Link href={`/cases/new?contactId=${c.id}`} className={buttonClass}>
            New case
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[300px_1fr]">
        {/* Left: contact details */}
        <aside className="space-y-6">
          <Card>
            <dl className="grid grid-cols-3 gap-2 text-center">
              <div>
                <dt className="text-xs text-slate-500">Open cases</dt>
                <dd className={`text-xl font-semibold ${c.stats.openCases ? "text-blue-700 dark:text-blue-400" : ""}`}>{c.stats.openCases}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">All cases</dt>
                <dd className="text-xl font-semibold">{c.stats.totalCases}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Last contact</dt>
                <dd className="mt-1 text-sm font-medium">{c.stats.lastContactAt ? relative(c.stats.lastContactAt) : "Never"}</dd>
              </div>
            </dl>
          </Card>
          <Card title="Contact information">
            <dl className="space-y-3">
              <Field label="Email">
                <a href={`mailto:${c.email}`} className="text-blue-700 hover:underline dark:text-blue-400">
                  {c.email}
                </a>
                {c.emails.map((e) => (
                  <div key={e} className="text-slate-500">{e}</div>
                ))}
              </Field>
              <Field label="Phone">{c.phones.length ? c.phones.map((p) => <div key={p}>{p}</div>) : null}</Field>
              <Field label="Address">{address ? <span className="whitespace-pre-line">{address}</span> : null}</Field>
              <Field label="Time zone">{c.timezone}</Field>
              <Field label="Preferred channel">{c.preferredChannel && c.preferredChannel[0].toUpperCase() + c.preferredChannel.slice(1)}</Field>
              <Field label="Customer since">{date(c.createdAt)}</Field>
            </dl>
          </Card>
        </aside>

        {/* Right: history */}
        <div className="min-w-0">
          <Tabs
            active={tab}
            tabs={[
              { key: "cases", label: "Cases", href: `/contacts/${c.id}`, count: c.cases.length },
              { key: "devices", label: "Devices", href: `/contacts/${c.id}?tab=devices`, count: c.devices.length },
              { key: "conversations", label: "Conversations", href: `/contacts/${c.id}?tab=conversations`, count: c.conversations.length },
              { key: "activity", label: "Activity", href: `/contacts/${c.id}?tab=activity` },
            ]}
          />

          {tab === "cases" && (
            <Card className="overflow-x-auto p-0!">
              {c.cases.length === 0 ? (
                <Empty>
                  No cases yet.{" "}
                  <Link href={`/cases/new?contactId=${c.id}`} className="text-blue-700 underline dark:text-blue-400">
                    Open the first one
                  </Link>
                </Empty>
              ) : (
                <table className="w-full text-sm">
                  <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
                    <tr>
                      <th className="px-5 py-3 font-medium">Case</th>
                      <th className="px-5 py-3 font-medium">Status</th>
                      <th className="px-5 py-3 font-medium">Severity</th>
                      <th className="px-5 py-3 font-medium">Owner</th>
                      <th className="px-5 py-3 font-medium">Opened</th>
                      <th className="px-5 py-3 font-medium">Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {c.cases.map((k) => (
                      <tr key={k.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3">
                          <Link href={`/cases/${k.id}`} className="font-medium text-blue-700 hover:underline dark:text-blue-400">
                            {k.subject}
                          </Link>
                          <div className="font-mono text-xs text-slate-500">
                            {k.caseNumber}
                            {k.category && ` · ${k.category.name}`}
                            {k.device && ` · ${[k.device.make, k.device.model].filter(Boolean).join(" ")}`}
                          </div>
                        </td>
                        <td className="px-5 py-3"><StatusBadge status={k.status} /></td>
                        <td className="px-5 py-3"><SeverityBadge severity={k.severity} /></td>
                        <td className="px-5 py-3">{k.owner?.name ?? <span className="text-slate-400">Unassigned</span>}</td>
                        <td className="px-5 py-3 whitespace-nowrap text-slate-500">{date(k.createdAt)}</td>
                        <td className="px-5 py-3 whitespace-nowrap"><Due at={k.dueAt} done={!isOpen(k.status)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}

          {tab === "devices" && (
            <div className="space-y-4">
              {c.devices.length === 0 && <Card><Empty>No devices on file.</Empty></Card>}
              <div className="grid gap-4 sm:grid-cols-2">
                {c.devices.map((d) => (
                  <Card key={d.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-medium">{deviceName(d)}</h3>
                        <p className="text-xs text-slate-500">{DEVICE_TYPES[d.type]} · {DEVICE_SOURCE[d.source]}</p>
                      </div>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-3">
                      <Field label="OS">{[d.osName, d.osVersion].filter(Boolean).join(" ")}</Field>
                      <Field label="Browser">{d.browser}</Field>
                      <Field label="Serial">{d.serialNumber && <span className="font-mono">{d.serialNumber}</span>}</Field>
                      <Field label="IMEI">{d.imei && <span className="font-mono">{d.imei}</span>}</Field>
                      <Field label="App version">{d.appVersion}</Field>
                      <Field label="Last seen">{relative(d.lastSeen)}</Field>
                    </dl>
                  </Card>
                ))}
              </div>
              <Card title="Add a device">
                <AddDeviceForm contactId={c.id} />
              </Card>
            </div>
          )}

          {tab === "conversations" && (
            <Card className="p-0!">
              {c.conversations.length === 0 ? (
                <Empty>No chats yet.</Empty>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {c.conversations.map((v) => (
                    <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                      <div>
                        <span className="font-medium">Web chat</span>
                        <span className="text-slate-500"> · {v._count.messages} messages · started {relative(v.startedAt)}</span>
                      </div>
                      <div className="flex items-center gap-3">
                        <Badge className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{v.status.toLowerCase()}</Badge>
                        {v.case && (
                          <Link href={`/cases/${v.case.id}`} className="font-mono text-xs text-blue-700 hover:underline dark:text-blue-400">
                            {v.case.caseNumber}
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {tab === "activity" && (
            <Card>{c.activity.length === 0 ? <Empty>No activity yet.</Empty> : <Timeline items={c.activity} showCase />}</Card>
          )}
        </div>
      </div>
    </>
  );
}
