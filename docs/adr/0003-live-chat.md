# ADR 0003: Live chat, widget and customer sign-in

Date: 2026-12-19 · Status: accepted

## Decision

**Every chat is a case.** A visitor must give an email before chatting. The API finds or creates
the contact by that email, opens a case (`source = CHAT`) and starts the conversation in one
transaction, so even an abandoned chat leaves a record on the contact's history.

**Typed emails are unverified.** Anyone can type someone else's email. A chat started that way:

- shows the visitor only that one conversation, never the contact's history;
- is marked `conversations.verified = false`, shown to agents as "Unverified email".

Customers prove their email with a **single-use sign-in link** (15 minutes, only a SHA-256 hash
stored, marked used atomically). Signed in, they see their cases and devices, add devices, and start
verified chats about a chosen device. The link request answers the same whether or not the email
exists. Links return to the page the customer was on (`?crm_login=…`), which must be an allowed site.

**Tokens carry an audience** and every check requires the right one:

| Audience | Holder | Lifetime |
| --- | --- | --- |
| `agent` | console server (HTTP-only cookie) | 8 h |
| `agent-socket` | console browser code, to open the socket | 2 min |
| `visitor` | widget, for one conversation | 7 days |
| `customer` | widget, after a sign-in link | 30 days |

So a visitor token can never act as an agent session, and the console's session token never reaches
browser JavaScript.

**Realtime is Socket.IO on the API port**, attached directly to the HTTP server (no NestJS gateway
packages). Two namespaces: `/agent` (console origin only, joins the organization's room) and
`/visitor` (organization's allowed sites, joins one conversation's room). With `VALKEY_URL` set,
the Redis adapter fans events out across API instances. Clients send through acknowledgements and
get `{ ok, data }` or `{ ok, error }`. REST endpoints mirror every action for scripts and tests.

**The widget** is Preact 10 in a Shadow DOM, bundled by esbuild to one script (~25 KB gzipped,
mostly the Socket.IO client) and served by the API at `/widget.js`. It reads the browser and OS
itself; the common user-agent parsers are AGPL-licensed. It only sends those details when the
customer ticks the consent box, or picks "this device" when signed in.

**Embedding control:** `organizations.widget_origins` lists the sites allowed to use an
organization's widget. Empty means any site (fine for development; set it in production).

## Consequences

- Public widget routes share the `/widget/:org/...` space with fixed routes such as
  `/widget/me/...` and `/widget/conversation`, so **`me` and `conversation` are reserved and can't
  be organization slugs.** Enforce this when organizations can be created through the UI.
- Rate limits (chat starts per IP, messages per conversation, sign-in links per IP and per email)
  are in memory, per API instance. Move them to Valkey if abuse across replicas becomes a concern.
- Dependency versions held back on purpose: Preact 10 and ioredis 5 rather than the newer majors,
  until their changes are reviewed.
- Email goes through SMTP (`SMTP_URL`). Docker Compose uses Mailpit to catch it; without SMTP the
  link is written to the API log.
