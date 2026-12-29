# Casper Reverie Magician

A customer support app. Customers chat from a small window on any website, an AI assistant answers first, and when a person is needed the app picks the right one and shows them the whole story.

**[Try the live demo](https://jamiecartin.github.io/casper-reverie-magician/)**: you play the customer and watch what the support team sees. It runs in your browser with made-up data.

![A support case with its live chat, details and timeline](docs/images/case.png)

## What it does

- **Every chat becomes a case** with a number, a severity and a timeline, so nothing gets lost.
- **The assistant goes first.** It sorts the case, tries to solve it, and hands over with a short summary. Asking for a person always works.
- **Routing picks who gets it** by skill, free capacity and severity, and says why. If nobody suitable is free, the case waits and is picked up when someone is.
- **Deadlines have alerts.** Team leads hear about a case before its target is missed, not after.
- **Agents get a console** with live chat, cases, customer profiles, search and a team board.
- **Several companies can share one install.** Tests check that they never see each other's records.

## Run it

You need Docker.

```bash
AI_PROVIDER=scripted docker compose up --build
```

| Open | What it is |
| --- | --- |
| http://localhost:4000/widget/demo | A pretend customer website with the chat window |
| http://localhost:3000 | The agent console. Sign in as `lead@example.com` with `demo-password-123` |
| http://localhost:8025 | Catches the emails the app sends, such as customer sign-in links |

Start a chat on the first page, say it's still not working, then answer it from **Live chat** in the console. The other demo accounts are in [seed.ts](apps/api/prisma/seed.ts).

`AI_PROVIDER=scripted` uses a short script in place of the AI, so it needs no key and costs nothing. To use a real model, set `ANTHROPIC_API_KEY` instead. With neither, chats go straight to people.

The passwords and secrets in `docker-compose.yml` are for trying it out. [SECURITY.md](SECURITY.md) lists what to change first on a real server.

## How it's built

```
apps/api       The server: NestJS, PostgreSQL through Prisma, Socket.IO for live chat
apps/console   The agent console: Next.js and Tailwind CSS
apps/widget    The chat window: Preact, one script tag on any site
apps/demo      The live demo: the real chat window and routing rules on one page, with no server
docs/adr       Why the main choices were made
```

Three places to start reading:

- [scoring.ts](apps/api/src/routing/scoring.ts) decides who gets a case. It's plain functions with no database, so the demo runs the same code.
- [ai-agent.service.ts](apps/api/src/ai/ai-agent.service.ts) runs the assistant. The rules that matter, such as handing over when asked, are in code and not left to the model.
- [chat.service.ts](apps/api/src/chat/chat.service.ts) moves a chat from the assistant to a person.

## Work on it

You need Node.js 22.12 or newer (24 is what the checks use) and Docker for the database.

```bash
cp .env.example .env
npm install
docker compose up -d db mailpit
npm run build
npm run db:deploy -w @crm/api
npm run db:seed
npm run dev:api        # http://localhost:4000
npm run dev:console    # http://localhost:3000, in a second terminal
```

| Command | What it checks |
| --- | --- |
| `npm test` | The rules on their own: routing, deadlines, case status, assistant limits, the demo |
| `npm run smoke` | The running API from the outside: sign-in, chats, routing, alerts, separation between companies |
| `npm run test:browser` | The real pages in Chromium, with the API and console running |
| `npm run typecheck` and `npm run licenses` | Types, and that no package has a license that restricts sharing the app |

GitHub Actions runs all of these on every push and publishes the demo from `main` when they pass.

## Limits

- The automated tests use the scripted assistant. The connection to a real AI model has not been tested with a live key.
- Request limits are counted in memory, so each copy of the server counts on its own.
- Admins can change skills, case limits and response targets in the console. Routing rules and score weights can only be changed in the database.
- There is no email channel, knowledge base or reporting.

## License

[MIT](LICENSE)
