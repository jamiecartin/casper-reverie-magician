import Link from "next/link";
import { Badge, buttonClass, Card, Empty, PageHeader, Pager } from "@/components/ui";
import { load, type ContactListItem, type Paged } from "@/lib/api";
import { fullName } from "@/lib/format";

export const metadata = { title: "Contacts · Casper Reverie Magician" };

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const { q = "", page = "1" } = await searchParams;
  const data = await load<Paged<ContactListItem>>(`/contacts?${new URLSearchParams({ q, page })}`);

  return (
    <>
      <PageHeader
        title="Contacts"
        subtitle={q ? `${data.total} matching “${q}”` : `${data.total} customers`}
        action={<Link href="/contacts/new" className={buttonClass}>New contact</Link>}
      />
      <form className="mb-4 flex gap-2">
        <input
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Filter by name, email or phone"
          aria-label="Filter contacts"
          className="w-full max-w-md rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
        />
      </form>
      <Card className="overflow-x-auto p-0!">
        {data.items.length === 0 ? (
          <Empty>No contacts found.</Empty>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs text-slate-500 uppercase dark:border-slate-800">
              <tr>
                <th className="px-5 py-3 font-medium">Name</th>
                <th className="px-5 py-3 font-medium">Email</th>
                <th className="px-5 py-3 font-medium">Phone</th>
                <th className="px-5 py-3 font-medium">Account</th>
                <th className="px-5 py-3 text-right font-medium">Open cases</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.items.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-5 py-3">
                    <Link href={`/contacts/${c.id}`} className="font-medium text-blue-700 hover:underline dark:text-blue-400">
                      {fullName(c)}
                    </Link>
                    {c.tags.map((t) => (
                      <Badge key={t} className="ml-2 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {t}
                      </Badge>
                    ))}
                  </td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{c.email}</td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{c.phones[0] ?? "—"}</td>
                  <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{c.account?.name ?? "—"}</td>
                  <td className="px-5 py-3 text-right tabular-nums">{c.openCases || <span className="text-slate-400">0</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Pager {...data} href={(p) => `/contacts?${new URLSearchParams({ q, page: String(p) })}`} />
    </>
  );
}
