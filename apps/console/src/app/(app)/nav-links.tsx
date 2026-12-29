"use client";

import Link from "next/link";
import { useSelectedLayoutSegment } from "next/navigation";
import { useRealtime } from "@/components/realtime";
import type { Role } from "@/lib/api";

const LINKS: { segment: string; href: string; label: string; roles?: Role[] }[] = [
  { segment: "cases", href: "/cases", label: "Cases" },
  { segment: "inbox", href: "/inbox", label: "Live chat" },
  { segment: "contacts", href: "/contacts", label: "Contacts" },
  { segment: "team", href: "/team", label: "Team", roles: ["LEAD", "ADMIN"] },
  { segment: "settings", href: "/settings", label: "Settings", roles: ["ADMIN"] },
];

export function NavLinks({ role }: { role: Role }) {
  // The segment of the page actually rendered, not the URL: while a contact is open in the side
  // panel over a case page, the URL is /contacts/… but the agent is still in Cases.
  const segment = useSelectedLayoutSegment();
  const { waiting, connected } = useRealtime();
  return (
    <nav className="flex gap-0.5 text-sm md:gap-1">
      {LINKS.filter((l) => !l.roles || l.roles.includes(role)).map((l) => {
        const active = segment === l.segment;
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 whitespace-nowrap md:px-3 ${
              active ? "bg-slate-100 font-medium dark:bg-slate-800" : "text-slate-600 hover:bg-slate-50 dark:text-slate-400 dark:hover:bg-slate-800/50"
            }`}
          >
            {l.label}
            {l.segment === "inbox" && waiting > 0 && (
              <span className="rounded-full bg-red-600 px-1.5 text-xs font-semibold text-white" aria-label={`${waiting} waiting`}>
                {waiting}
              </span>
            )}
            {l.segment === "inbox" && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${connected ? "bg-emerald-500" : "bg-slate-300 dark:bg-slate-600"}`}
                title={connected ? "Live chat connected" : "Live chat connecting…"}
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
