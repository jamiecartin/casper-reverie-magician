# ADR 0005: AI support agent

Date: 2026-12-19 · Status: accepted

## Decision

**The AI answers chats first** when an AI provider is configured and the organization has the
assistant on (`organizations.ai_enabled`, switchable in Settings). The case is still created when
the chat starts; it is routed to a person only when the AI hands off. Without a provider, chats go
straight to people.

**Claude through the Messages API, loop hosted in our API.** Each customer message runs a short
tool loop (at most 6 model calls) in `apps/api/src/ai/ai-agent.service.ts`. Defaults: model
`claude-opus-5-5` (`AI_MODEL`), effort `medium` (`AI_EFFORT`), `max_tokens` 16000, the system
prompt cached, every tool `strict: true`, and server-side fallback on
(`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`), so a policy decline is
retried on a fallback model within the same call.

Why not Managed Agents (Anthropic's hosted agent loop and sandbox)? This is a self-hosted
open-source app; every tool reads and writes the app's own database in real time, per chat
message, and installs must work with nothing more than an API key.

Why a hand-written loop rather than the SDK's tool runner? The loop runs against a
`MessagesClient` interface, so the end-to-end tests can swap in a deterministic stand-in
(`AI_PROVIDER=scripted`) with no key or token cost, and the code needs exact control over round
limits, per-tool timeline logging and the handoff rules below.

**Tools are scoped to the one chat:** update the case's subject/category/severity (what routing
uses), record the customer's device, look up past cases (signed-in customers only), add an internal
note, hand off to a person, resolve the case. Every call is logged on the timeline (`AI_ACTION`).

**Rules enforced in code, whatever the model does:**

- A message asking for a person hands off **without calling the model**.
- A refusal that survives the fallback, an API error, an empty reply, a runaway tool loop, or more
  than `AI_MAX_TURNS` assistant replies all hand off.
- Unverified customers (typed-in email): the prompt forbids account history and the
  `search_past_cases` tool refuses.
- An agent can take over at any time; the AI never posts once a person has joined.
- Optional `AI_MASK_PII=true` replaces emails and phone numbers in customer text before it is sent.

On handoff the AI writes a three-line summary (issue, what was tried, mood) to the case
(`AI_SUMMARY`), the chat moves to Waiting, and the case is routed (ADR 0004).

**History sent to the model** is rebuilt from the stored transcript each turn (customer and
assistant text only). Thinking blocks from earlier turns are not kept, so each turn starts fresh;
within a turn, assistant content is passed back unchanged between tool rounds.

## Not done yet

- Providers other than Anthropic (OpenAI-compatible, local models). The
  `MessagesClient` seam is where they would plug in.
- Answers drawn from a knowledge base.
