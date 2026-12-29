import Link from "next/link";
import { buttonClass, Card, Due, Empty, PageHeader, Pager, SeverityBadge, StatusBadge, Tabs } from "@/components/ui";
import { load, type CaseListItem, type Paged } from "@/lib/api";
import { fullName, isOpen, relative } from "@/lib/format";

export const metadata = { title: "Cases · Casper Reverie Magician" };

const VIEWS = {
  mine: { label: "My open cases", empty: "Nothing assigned to you. Check Unassigned for cases to pick up." },
  unassigned: { label: "Unassigned", empty: "Every open case has an owner." },
  open: { label: "All open", empty: "No open cases." },
  all: { label: "All cases", empty: "No cases yet." },
} as const;
type View = keyof typeof VIEWS;

export default async function CasesPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; page?: string }> }) {
  const sp = await searchParams;
  const view: View = sp.view && sp.view in VIEWS ? (sp.view as View) : "mine";
  const q = sp.q ?? "";
  const params = (extra: Record<string, string> = {}) => new URLSearchParams({ view, ...(q ? { q } : {}), ...extra });
  const data = await load<Paged<CaseListItem>>(`/cases?${params({ page: sp.page ?? "1" })}`);

  return (
    <>
      <PageHeader
        title="Cases"
        subtitle="Most urgent first: severity, then SLA deadline."
        action={<Link href="/cases/new" className={buttonClass}>New case</Link>}
      />
      <Tabs
        active={view}
        tabs={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v].label, href: `/cases?view=${v}` }))}
      />
      <form className="mb-4">
        <input type="hidden" name="view" value={view} />
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Filter by case number or subject"
          aria-label="Filter cases"
          className="w-full max-w-md rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
        />
      </form>
      <Card className="overflow-x-auto p-0!">
        {data.items.length === 0 ? (
          <Empty>{q ? `No cases match “${q}”.` : VIEWS[view].empty}</Empty>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
              <tr>
                <th className="px-3 py-3 font-medium sm:px-5">Case</th>
                <th className="hidden px-3 py-3 font-medium sm:table-cell sm:px-5">Customer</th>
                <th className="px-3 py-3 font-medium sm:px-5">Severity</th>
                <th className="hidden px-3 py-3 font-medium sm:table-cell sm:px-5">Status</th>
                <th className="hidden px-3 py-3 font-medium sm:table-cell sm:px-5">Owner</th>
                <th className="px-3 py-3 font-medium sm:px-5">First response</th>
                <th className="hidden px-3 py-3 font-medium sm:table-cell sm:px-5">Updated</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.items.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="max-w-xs px-3 py-3 sm:px-5">
                    <Link href={`/cases/${c.id}`} className="font-medium text-blue-700 hover:underline dark:text-blue-400">
                      {c.subject}
                    </Link>
                    <div className="font-mono text-xs text-slate-500">
                      {c.caseNumber}
                      {c.category && <span className="hidden sm:inline"> · {c.category.name}</span>}
                    </div>
                    <div className="text-xs text-slate-500 sm:hidden">{fullName(c.contact)}</div>
                  </td>
                  <td className="hidden px-3 py-3 sm:table-cell sm:px-5">
                    <Link href={`/contacts/${c.contact.id}`} className="hover:underline">
                      {fullName(c.contact)}
                    </Link>
                  </td>
                  <td className="px-3 py-3 sm:px-5"><SeverityBadge severity={c.severity} /></td>
                  <td className="hidden px-3 py-3 sm:table-cell sm:px-5"><StatusBadge status={c.status} /></td>
                  <td className="hidden px-3 py-3 whitespace-nowrap sm:table-cell sm:px-5">
                    {c.owner?.name ?? <span className="text-slate-400">{c.queue ? c.queue.name : "Unassigned"}</span>}
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap sm:px-5">{c.firstRespondedAt ? <span className="text-slate-500">Responded</span> : <Due at={c.firstResponseDueAt} done={!isOpen(c.status)} />}</td>
                  <td className="hidden px-3 py-3 whitespace-nowrap text-slate-500 sm:table-cell sm:px-5">{relative(c.updatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Pager {...data} href={(p) => `/cases?${params({ page: String(p) })}`} />
    </>
  );
}
