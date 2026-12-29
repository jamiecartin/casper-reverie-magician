import Link from "next/link";
import { Card, Empty, PageHeader, SeverityBadge, StatusBadge } from "@/components/ui";
import { load, type SearchResults } from "@/lib/api";
import { deviceName, fullName } from "@/lib/format";

export const metadata = { title: "Search · Casper Reverie Magician" };

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const r = await load<SearchResults>(`/search?${new URLSearchParams({ q })}`);
  const count = r.contacts.length + r.cases.length + r.devices.length;

  return (
    <div className="max-w-4xl">
      <PageHeader
        title="Search"
        subtitle={q.trim().length < 2 ? "Type at least 2 characters in the search box." : `${count} result${count === 1 ? "" : "s"} for “${q}”`}
      />
      {q.trim().length >= 2 && count === 0 && (
        <Card>
          <Empty>Nothing found. Try a name, email, phone number, case number (e.g. CS-2026-000001) or device serial.</Empty>
        </Card>
      )}
      <div className="space-y-6">
        {r.contacts.length > 0 && (
          <Card title="Contacts">
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {r.contacts.map((c) => (
                <li key={c.id} className="py-2.5">
                  <Link href={`/contacts/${c.id}`} className="font-medium text-blue-700 hover:underline dark:text-blue-400">{fullName(c)}</Link>
                  <span className="ml-2 text-sm text-slate-500">{[c.email, ...c.phones].join(" · ")}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {r.cases.length > 0 && (
          <Card title="Cases">
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {r.cases.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <Link href={`/cases/${c.id}`} className="font-medium text-blue-700 hover:underline dark:text-blue-400">{c.subject}</Link>
                    <div className="font-mono text-xs text-slate-500">{c.caseNumber} · {fullName(c.contact)}</div>
                  </div>
                  <div className="flex gap-2"><StatusBadge status={c.status} /><SeverityBadge severity={c.severity} /></div>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {r.devices.length > 0 && (
          <Card title="Devices">
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {r.devices.map((d) => (
                <li key={d.id} className="py-2.5">
                  <span className="font-medium">{deviceName(d)}</span>
                  <span className="ml-2 font-mono text-xs text-slate-500">{d.serialNumber ?? d.imei}</span>
                  <span className="text-sm text-slate-500"> · owned by </span>
                  <Link href={`/contacts/${d.contact.id}?tab=devices`} className="text-sm text-blue-700 hover:underline dark:text-blue-400">{fullName(d.contact)}</Link>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}
