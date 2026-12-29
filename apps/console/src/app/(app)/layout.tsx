import Link from "next/link";
import { NotificationBell, StatusMenu } from "@/components/header-tools";
import { RealtimeProvider } from "@/components/realtime";
import { load, type AgentProfile } from "@/lib/api";
import { logout } from "../actions";
import { NavLinks } from "./nav-links";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [me, inbox, notes] = await Promise.all([
    load<AgentProfile>("/auth/me"),
    load<{ counts: { waiting: number } }>("/conversations"),
    load<{ unread: number }>("/notifications"),
  ]);
  // The address the *browser* uses to reach the API for live chat (API_URL may be Docker-internal).
  const publicApiUrl = process.env.PUBLIC_API_URL ?? process.env.API_URL ?? "http://localhost:4000";

  return (
    <RealtimeProvider apiUrl={publicApiUrl} initialWaiting={inbox.counts.waiting}>
    <div className="min-h-screen">
      <header className="z-10 border-b border-slate-200 bg-white/95 backdrop-blur md:sticky md:top-0 dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
          <Link href="/cases" className="font-semibold whitespace-nowrap" title="Casper Reverie Magician">
            <span className="xl:hidden">Casper</span>
            <span className="hidden xl:inline">Casper Reverie Magician</span>
            <span className="ml-1.5 hidden font-normal text-slate-500 2xl:inline dark:text-slate-400">· {me.organization.name}</span>
          </Link>
          {/* On a phone: name and account on the first row, then the links, then search. */}
          <div className="order-1 -mx-2 w-full overflow-x-auto md:order-none md:mx-0 md:w-auto md:overflow-visible">
            <NavLinks role={me.role} />
          </div>
          <form action="/search" className="order-2 w-full md:order-none md:ml-auto md:w-44 xl:w-64">
            <label className="sr-only" htmlFor="global-search">
              Search contacts, cases and devices
            </label>
            <input
              id="global-search"
              name="q"
              type="search"
              placeholder="Search name, email, phone, case #, serial"
              className="w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm outline-none focus:border-blue-600 focus:bg-white focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950"
            />
          </form>
          <div className="ml-auto flex items-center gap-2 md:ml-0">
            <StatusMenu initial={me.status} />
            <NotificationBell initialUnread={notes.unread} />
          </div>
          <form action={logout} className="flex items-center gap-3 text-sm">
            <span className="hidden text-slate-500 2xl:inline dark:text-slate-400" title={me.email}>
              {me.name}
            </span>
            <button type="submit" className="rounded-md border border-slate-300 px-2.5 py-1 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800">
              Sign out
            </button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">{children}</main>
    </div>
    </RealtimeProvider>
  );
}
