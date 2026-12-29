import Link from "next/link";
import { Badge, Card, Empty, PageHeader, SeverityBadge } from "@/components/ui";
import { load, type Inbox, type InboxItem } from "@/lib/api";
import { fullName, relative } from "@/lib/format";
import { LiveRefresh } from "@/components/live-refresh";

export const metadata = { title: "Live chat · Casper Reverie Magician" };

export default async function InboxPage() {
  const inbox = await load<Inbox>("/conversations");
  return (
    <>
      <LiveRefresh events={["inbox"]} />
      <PageHeader
        title="Live chat"
        subtitle="Updates as customers start chats and send messages. Open one to join it."
      />
      {inbox.withAi.length > 0 && (
        <Card title={`With the AI assistant (${inbox.counts.withAi})`} className="mb-6 p-0! [&>div]:px-5 [&>div]:pt-5">
          <List items={inbox.withAi} />
        </Card>
      )}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title={`Waiting (${inbox.counts.waiting})`} className="p-0! [&>div]:px-5 [&>div]:pt-5">
          {inbox.waiting.length === 0 ? <Empty>No one is waiting.</Empty> : <List items={inbox.waiting} waiting />}
        </Card>
        <Card title={`In progress (${inbox.counts.live})`} className="p-0! [&>div]:px-5 [&>div]:pt-5">
          {inbox.live.length === 0 ? <Empty>No live chats.</Empty> : <List items={inbox.live} />}
        </Card>
      </div>
    </>
  );
}

function List({ items, waiting = false }: { items: InboxItem[]; waiting?: boolean }) {
  return (
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {items.map((i) => (
        <li key={i.id}>
          <Link
            href={i.case ? `/cases/${i.case.id}` : `/contacts/${i.contact.id}`}
            className="block px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">
                {fullName(i.contact)}
                {!i.verified && (
                  <Badge className="ml-2 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">Unverified email</Badge>
                )}
              </span>
              <span className={`text-xs whitespace-nowrap ${waiting ? "font-medium text-red-600 dark:text-red-400" : "text-slate-500"}`}>
                {waiting ? `Waiting ${relative(i.startedAt).replace(" ago", "")}` : relative(i.lastMessageAt)}
              </span>
            </div>
            {i.lastMessage && (
              <p className="mt-1 truncate text-sm text-slate-600 dark:text-slate-300">
                {i.lastMessage.senderType === "AGENT" && <span className="text-slate-400">Agent: </span>}
                {i.lastMessage.body}
              </p>
            )}
            {i.case && (
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <span className="font-mono">{i.case.caseNumber}</span>
                <SeverityBadge severity={i.case.severity} />
                <span>{i.case.owner ? i.case.owner.name : "Unassigned"}</span>
              </div>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
