"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useRealtime } from "./realtime";

/**
 * Re-renders the (server-rendered) page when any of the given realtime events arrives, e.g.
 * "inbox" (chats) or "team" (routing, presence, SLA alerts). Bursts are coalesced.
 */
export function LiveRefresh({ events }: { events: string[] }) {
  const router = useRouter();
  const { socket } = useRealtime();
  const key = events.join(",");
  useEffect(() => {
    if (!socket) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 300);
    };
    const names = key.split(",");
    for (const e of names) socket.on(e, refresh);
    return () => {
      for (const e of names) socket.off(e, refresh);
      clearTimeout(timer);
    };
  }, [socket, router, key]);
  return null;
}
