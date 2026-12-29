import type { ChatMessage } from "./api";

/** Joins the saved chat with messages that arrived live, without duplicates, oldest first. */
export function merge(saved: ChatMessage[], live: ChatMessage[]): ChatMessage[] {
  const known = new Set(saved.map((m) => m.id));
  return [...saved, ...live.filter((m) => !known.has(m.id))].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
