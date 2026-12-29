# ADR 0004: Case routing and SLA escalation

Date: 2026-12-19 · Status: accepted

## Decision

**Routing runs whenever a case needs an owner**: a new unassigned case, a new chat, an owner
removed, a reopen, or a change of category or severity on an unowned case. It also re-checks
waiting cases when capacity appears: an agent comes online, an owned case is handed off or
finished, or an admin raises capacity or skill levels. A chat the AI assistant is still handling is
left alone until it hands over.

Per case:

1. The category gives the required skill (uncategorized cases use each agent's best skill).
2. Admin routing rules, lowest priority number first; the first match wins and can set a queue,
   a different skill, or a specific agent.
3. Candidates are **online** agents with the skill. Eligible: level ≥ 1 (≥ 4 for P1) and under
   their case limit.
4. `score = skill × level + load × (1 − open / max) + senior bonus` (P1 or P2, level 4+). Ties go
   to whoever waited longest since their last case. Weights are per organization
   (`organizations.routing_weights`, default skill 3, load 2, P1 bonus 3, P2 bonus 2).
5. No eligible agent: the case waits in its queue (the skill's queue unless a rule chose one).

The rules are pure functions in `apps/api/src/routing/scoring.ts` with unit tests. Each
organization's routing takes a Postgres advisory lock, so two cases arriving together can't both
count the same free slot.

**Presence:** only `ONLINE` agents receive cases. The console sets an agent Online at sign-in and
Offline at sign-out; agents can switch to Away; leads can set anyone's status. An agent whose
console has been closed for `AUTO_AWAY_MINUTES` (default 5) becomes Away.

**SLA escalation is a sweep, not a job queue.** Every `SLA_SWEEP_SECONDS` (default 30) the API
checks deadlines:

- 75% of the first-response or resolution target used → warn team leads (admins if there are no
  leads) and the owner.
- Target missed → alert them again; an unassigned case is routed with a widened search (level 3+,
  capacity ignored).

Each alert fires once (flags on the case) and is written to the case timeline (`SLA_ALERT`). A
transaction-level advisory lock means one instance sweeps at a time, so several API replicas don't
double the alerts. Admins can run a sweep immediately (`POST /admin/sla/sweep`).

**The two targets start at different times.** Resolution counts from when the case was opened. First
response counts from when the customer began waiting for a person: `cases.response_clock_from`. While
the AI assistant has the chat that is empty and no first-response target runs, because the assistant
answers in seconds. It starts when the assistant hands over or an agent steps in. Before this, a
chat the assistant was handling well still raised a "target missed" alert, and the widened search
could give its case to an agent.

**Notifications** are stored per agent and pushed to all their open tabs (`agent:<id>` socket room):
a bell with unread count, and toasts.

## Also decided

- **No BullMQ.** A job queue was the first idea for SLA timers. A database sweep needs no new
  dependency, survives restarts without re-scheduling jobs, and is easy to reason about. Valkey
  stays for Socket.IO. Revisit if sweeps get slow at very large case volumes.

## Consequences

- Socket counts for auto-away are per API instance. With several replicas an agent connected to
  another instance can be marked Away early; they set themselves Online again.
- Routing settings UI covers skills, capacity and SLA targets. Routing rules and weights are
  editable through the database for now; a rules editor is a follow-up.
