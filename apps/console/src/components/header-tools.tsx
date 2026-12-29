"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { getNotifications, markNotificationsRead, setMyStatus } from "@/app/(app)/actions";
import type { AgentStatus, AppNotification } from "@/lib/api";
import { relative } from "@/lib/format";
import { useRealtime } from "./realtime";

const STATUS: Record<AgentStatus, { label: string; dot: string; hint: string }> = {
  ONLINE: { label: "Online", dot: "bg-emerald-500", hint: "Receiving routed cases" },
  AWAY: { label: "Away", dot: "bg-amber-500", hint: "Not receiving new cases" },
  OFFLINE: { label: "Offline", dot: "bg-slate-400", hint: "Not receiving new cases" },
};

/** The agent's own availability. Only Online agents receive routed cases. */
export function StatusMenu({ initial }: { initial: AgentStatus }) {
  const [status, setStatus] = useState(initial);
  const [pending, start] = useTransition();
  const router = useRouter();
  useEffect(() => setStatus(initial), [initial]);
  return (
    <label className="flex items-center gap-1.5 text-sm" title={STATUS[status].hint}>
      <span className={`h-2 w-2 rounded-full ${STATUS[status].dot}`} aria-hidden />
      <span className="sr-only">Your status</span>
      <select
        value={status}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as AgentStatus;
          setStatus(next);
          start(async () => {
            await setMyStatus(next);
            router.refresh();
          });
        }}
        className="rounded-md border border-transparent bg-transparent py-1 pr-6 pl-1 text-sm hover:border-slate-300 focus:border-blue-600 dark:hover:border-slate-700"
      >
        {(Object.keys(STATUS) as AgentStatus[]).map((s) => (
          <option key={s} value={s}>
            {STATUS[s].label}
          </option>
        ))}
      </select>
    </label>
  );
}

const ICON: Record<AppNotification["type"], string> = { CASE_ASSIGNED: "📥", SLA_WARNING: "⏳", SLA_BREACHED: "🚨" };

/** Bell with unread count, a dropdown of recent alerts, and a toast when a new one arrives. */
export function NotificationBell({ initialUnread }: { initialUnread: number }) {
  const { socket } = useRealtime();
  const router = useRouter();
  const [unread, setUnread] = useState(initialUnread);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[] | null>(null);
  const [toasts, setToasts] = useState<AppNotification[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!socket) return;
    const onNote = (n: AppNotification) => {
      setUnread((u) => u + 1);
      setItems((list) => (list ? [n, ...list] : list));
      setToasts((t) => [...t, n].slice(-3));
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== n.id)), 8000);
      if (n.type !== "CASE_ASSIGNED") router.refresh();
    };
    socket.on("notification", onNote);
    return () => {
      socket.off("notification", onNote);
    };
  }, [socket, router]);

  // Close the dropdown on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next) {
      const r = await getNotifications();
      setItems(r.items);
      setUnread(r.unread);
    }
  };

  const openOne = async (n: AppNotification) => {
    setOpen(false);
    if (!n.readAt) {
      const r = await markNotificationsRead([n.id]);
      setUnread(r.unread);
      setItems((list) => list?.map((x) => (x.id === n.id ? { ...x, readAt: new Date().toISOString() } : x)) ?? null);
    }
    if (n.caseId) router.push(`/cases/${n.caseId}`);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        className="relative rounded-md px-2 py-1 text-lg leading-none hover:bg-slate-100 dark:hover:bg-slate-800"
      >
        🔔
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[11px] leading-[18px] font-semibold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
            <span className="text-sm font-medium">Notifications</span>
            {unread > 0 && (
              <button
                type="button"
                className="text-xs text-blue-700 hover:underline dark:text-blue-400"
                onClick={async () => {
                  setUnread((await markNotificationsRead()).unread);
                  setItems((list) => list?.map((x) => ({ ...x, readAt: x.readAt ?? new Date().toISOString() })) ?? null);
                }}
              >
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {items === null && <li className="px-4 py-6 text-center text-sm text-slate-500">Loading…</li>}
            {items?.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">Nothing yet.</li>}
            {items?.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => openOne(n)}
                  className={`flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 ${n.readAt ? "" : "bg-blue-50/60 dark:bg-blue-950/30"}`}
                >
                  <span aria-hidden>{ICON[n.type]}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm ${n.readAt ? "" : "font-medium"}`}>{n.title}</span>
                    {n.body && <span className="block truncate text-xs text-slate-500">{n.body}</span>}
                    <span className="block text-xs text-slate-400">{relative(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Toasts, rendered on <body>: the header's backdrop blur would otherwise trap position:fixed. */}
      {typeof document !== "undefined" &&
        createPortal(
      <div className="pointer-events-none fixed right-4 bottom-4 z-40 flex w-80 flex-col gap-2" aria-live="polite">
        {toasts.map((n) => (
          <Link
            key={n.id}
            href={n.caseId ? `/cases/${n.caseId}` : "#"}
            onClick={() => setToasts((t) => t.filter((x) => x.id !== n.id))}
            className={`pointer-events-auto rounded-xl border px-4 py-3 shadow-lg ${
              n.type === "SLA_BREACHED"
                ? "border-red-200 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950 dark:text-red-100"
                : n.type === "SLA_WARNING"
                  ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
                  : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900"
            }`}
          >
            <span className="block text-sm font-medium">
              {ICON[n.type]} {n.title}
            </span>
            {n.body && <span className="mt-0.5 block truncate text-xs opacity-80">{n.body}</span>}
          </Link>
        ))}
      </div>,
          document.body,
        )}
    </div>
  );
}
