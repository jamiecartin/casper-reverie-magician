"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { getInboxCounts, getSocketToken } from "@/app/(app)/actions";

export interface InboxEvent {
  conversationId: string;
  status: "BOT" | "WAITING" | "LIVE" | "ENDED";
  event: "started" | "message" | "joined" | "ended" | "handoff";
}

interface Realtime {
  socket: Socket | null;
  connected: boolean;
  waiting: number;
  /** Subscribe to inbox events for this organization. Returns an unsubscribe function. */
  onInbox: (fn: (e: InboxEvent) => void) => () => void;
}

const RealtimeContext = createContext<Realtime>({ socket: null, connected: false, waiting: 0, onInbox: () => () => undefined });
export const useRealtime = () => useContext(RealtimeContext);

/**
 * One socket per browser tab to the API's /agent namespace. Each (re)connect fetches a fresh
 * 2-minute ticket through a server action, so the session token never reaches the browser.
 */
export function RealtimeProvider({ apiUrl, initialWaiting, children }: { apiUrl: string; initialWaiting: number; children: React.ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [waiting, setWaiting] = useState(initialWaiting);
  const listeners = useRef(new Set<(e: InboxEvent) => void>());

  useEffect(() => {
    const s = io(`${apiUrl}/agent`, {
      transports: ["websocket", "polling"],
      auth: (cb) => {
        getSocketToken().then(
          (token) => cb({ token }),
          () => cb({ token: "" }),
        );
      },
    });
    s.on("connect", () => setConnected(true));
    s.on("disconnect", () => setConnected(false));
    s.on("inbox", (e: InboxEvent) => {
      listeners.current.forEach((fn) => fn(e));
      if (e.event !== "message") void getInboxCounts().then((c) => setWaiting(c.waiting));
    });
    setSocket(s);
    return () => {
      s.disconnect();
    };
  }, [apiUrl]);

  // Show waiting chats in the tab title, so agents notice from another tab.
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\) /, "");
    document.title = waiting > 0 ? `(${waiting}) ${base}` : base;
  }, [waiting]);

  const onInbox = useCallback((fn: (e: InboxEvent) => void) => {
    listeners.current.add(fn);
    return () => {
      listeners.current.delete(fn);
    };
  }, []);

  return <RealtimeContext.Provider value={{ socket, connected, waiting, onInbox }}>{children}</RealtimeContext.Provider>;
}

/** Emit with acknowledgement; resolves with data or rejects with the server's message. */
export function emitAck<T>(socket: Socket | null, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) return reject(new Error("Not connected to live chat. Reconnecting…"));
    socket.timeout(10_000).emit(event, payload, (err: Error | null, res?: { ok: boolean; data?: T; error?: string }) => {
      if (err) return reject(new Error("Live chat didn't respond. Try again."));
      if (!res?.ok) return reject(new Error(res?.error ?? "Something went wrong"));
      resolve(res.data as T);
    });
  });
}
