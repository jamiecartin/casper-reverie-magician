"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { emitAck, useRealtime } from "@/components/realtime";
import { Badge, buttonClass, secondaryButtonClass } from "@/components/ui";
import type { ChatMessage } from "@/lib/api";

type Status = "BOT" | "WAITING" | "LIVE" | "ENDED";

/**
 * The case's chat, live: new messages appear as they arrive, and the agent can join, reply and
 * end the chat. Joining also takes the case and moves it to In progress, so the page refreshes.
 */
export function LiveChat({
  conversationId,
  initialStatus,
  initialMessages,
  verified,
  customerName,
  canHandle,
}: {
  conversationId: string;
  initialStatus: Status;
  initialMessages: ChatMessage[];
  verified: boolean;
  customerName: string;
  /** False when another agent owns the case and this agent isn't a lead. */
  canHandle: boolean;
}) {
  const router = useRouter();
  const { socket, connected } = useRealtime();
  const [messages, setMessages] = useState(initialMessages);
  const [status, setStatus] = useState<Status>(initialStatus);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  // Watch this conversation while the page is open; re-sync after every reconnect.
  useEffect(() => {
    if (!socket) return;
    const add = (m: ChatMessage) =>
      m.conversationId === conversationId && setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
    const onStatus = (e: { id: string; status: Status }) => {
      if (e.id !== conversationId) return;
      setStatus(e.status);
      router.refresh();
    };
    const watch = () =>
      emitAck<{ status: Status; messages: ChatMessage[] }>(socket, "watch", { conversationId }).then(
        (c) => {
          setMessages(c.messages);
          setStatus(c.status);
        },
        (err: Error) => setError(err.message),
      );
    socket.on("message", add);
    socket.on("conversation", onStatus);
    socket.on("connect", watch);
    if (socket.connected) void watch();
    return () => {
      socket.off("message", add);
      socket.off("conversation", onStatus);
      socket.off("connect", watch);
      socket.emit("unwatch", { conversationId });
    };
  }, [socket, conversationId, router]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length]);

  const run = async (fn: () => Promise<unknown>, refresh = false) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      if (refresh) router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    void run(async () => {
      const m = await emitAck<ChatMessage>(socket, "message", { conversationId, body });
      setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
      setText("");
    }, status !== "LIVE");
  };

  const ended = status === "ENDED";
  return (
    <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-medium">Live chat</h2>
          <StatusPill status={status} />
          {!verified && (
            <Badge className="bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
              <span title="The customer typed this email but hasn't proved they own it. Don't share account details until you've verified them.">
                Unverified email
              </span>
            </Badge>
          )}
          {!connected && !ended && <span className="text-xs text-slate-500">Reconnecting…</span>}
        </div>
        <div className="flex gap-2">
          {(status === "WAITING" || status === "BOT") && canHandle && (
            <button className={buttonClass} disabled={busy} onClick={() => run(() => emitAck(socket, "join", { conversationId }), true)}>
              {status === "BOT" ? "Take over from assistant" : "Join chat"}
            </button>
          )}
          {!ended && canHandle && status === "LIVE" && (
            <button className={secondaryButtonClass} disabled={busy} onClick={() => run(() => emitAck(socket, "end", { conversationId }), true)}>
              End chat
            </button>
          )}
        </div>
      </div>

      <ol ref={listRef} className="max-h-[28rem] space-y-2 overflow-y-auto px-5 py-4" aria-live="polite">
        {messages.map((m) =>
          m.senderType === "SYSTEM" ? (
            <li key={m.id} className="py-1 text-center text-xs text-slate-500">
              {m.body}
            </li>
          ) : (
            <li key={m.id} className={`flex ${m.senderType === "CUSTOMER" ? "" : "justify-end"}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${
                  m.senderType === "CUSTOMER"
                    ? "rounded-bl-sm bg-slate-100 dark:bg-slate-800"
                    : m.senderType === "AI"
                      ? "rounded-br-sm bg-emerald-50 text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100"
                      : "rounded-br-sm bg-blue-600 text-white"
                }`}
              >
                <div className="mb-0.5 text-xs opacity-70">
                  {m.senderType === "CUSTOMER" ? customerName : m.senderType === "AI" ? "AI agent" : (m.agentName ?? "Agent")} ·{" "}
                  {new Date(m.createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                </div>
                {m.body}
              </div>
            </li>
          ),
        )}
      </ol>

      {error && (
        <p role="alert" className="px-5 pb-2 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      {ended ? (
        <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-500 dark:border-slate-800">
          This chat has ended. Notes marked visible to the customer won&apos;t reach them until they chat again.
        </p>
      ) : canHandle ? (
        <form onSubmit={send} className="flex gap-2 border-t border-slate-100 px-5 py-3 dark:border-slate-800">
          <label className="sr-only" htmlFor="chat-reply">
            Reply to {customerName}
          </label>
          <textarea
            id="chat-reply"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) send(e);
            }}
            rows={2}
            maxLength={4000}
            placeholder={status === "WAITING" ? `Reply to join the chat with ${customerName}…` : `Reply to ${customerName}…`}
            className="flex-1 resize-none rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950"
          />
          <button type="submit" className={`${buttonClass} self-end`} disabled={busy || !text.trim()}>
            Send
          </button>
        </form>
      ) : (
        <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-500 dark:border-slate-800">
          Another agent owns this case. A lead can reassign it to you.
        </p>
      )}
    </section>
  );
}

function StatusPill({ status }: { status: Status }) {
  const map: Record<Status, [string, string]> = {
    BOT: ["With AI assistant", "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"],
    WAITING: ["Waiting for an agent", "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"],
    LIVE: ["Live", "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"],
    ENDED: ["Ended", "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"],
  };
  const [label, cls] = map[status];
  return <Badge className={cls}>{label}</Badge>;
}
