import assert from "node:assert/strict";
import { it } from "node:test";
import type { ChatMessage } from "./api";
import { merge } from "./messages";

const message = (id: string, second: number): ChatMessage => ({
  id,
  conversationId: "c",
  senderType: "AI",
  body: id,
  createdAt: `2026-01-05T10:00:0${second}.000Z`,
  agentName: null,
});

it("keeps a message that arrived while the chat was loading, once and in order", () => {
  const [a, b, c] = [message("a", 1), message("b", 2), message("c", 3)];
  assert.deepEqual(merge([a, c], [b, c]).map((m) => m.id), ["a", "b", "c"]);
});
