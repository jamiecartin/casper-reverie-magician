import { useEffect, useReducer, useState } from "preact/hooks";
import { minLevel } from "../../api/src/routing/scoring.js";
import { desk, type Case } from "./desk.js";

const SEVERITY = { P1: "P1 Critical", P2: "P2 High", P3: "P3 Normal", P4: "P4 Low" } as const;
const CHAT = { BOT: "With the assistant", WAITING: "Waiting for a person", LIVE: "Live with a person", ENDED: "Ended" } as const;

/** Redraws whenever the desk changes, and every 20 seconds so the countdown stays right. */
function useDesk() {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const stop = desk.onChange(() => redraw(0));
    const timer = setInterval(() => redraw(0), 20_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, []);
  return desk;
}

export function Page() {
  const { current, team } = useDesk();
  return (
    <main>
      <header>
        <h1>Casper Reverie Magician</h1>
        <p>
          A customer support app. You're the customer in the chat window, and this page shows what the support team sees. Everything here is made up and
          stays in your browser.
        </p>
        <p class="links">
          <a href="https://github.com/jamiecartin/casper-reverie-magician">Code and the full app on GitHub</a>
        </p>
      </header>

      <Next c={current} />
      {current && <CaseCard c={current} />}
      {current?.routing && <Routing c={current} />}

      <section aria-labelledby="team">
        <h2 id="team">The team</h2>
        <p class="muted">Take people offline or bring them back to see how routing changes.</p>
        <ul class="team">
          {team.map((t) => (
            <li key={t.id}>
              <label>
                <input type="checkbox" checked={t.online} onChange={(e) => desk.setOnline(t.id, e.currentTarget.checked)} />
                <strong>{t.name}</strong>
              </label>
              <span class="muted">
                {Object.entries(t.skills)
                  .map(([skill, level]) => `${skill} ${level}`)
                  .join(", ")}
              </span>
              <span class="muted nowrap">
                {t.open} of {t.max} cases
              </span>
            </li>
          ))}
        </ul>
      </section>

      <footer class="muted">
        <p>
          In this demo the assistant is a short script, not an AI, so it costs nothing and needs no key. The full app connects to an AI model. The chat
          window, the routing and the deadlines run the same code as the full app.
        </p>
      </footer>
    </main>
  );
}

/** One line on what to try now. */
function Next({ c }: { c: Case | null }) {
  const text = !c
    ? "Press Start chat in the chat window. An example is already filled in. The round button opens and closes the window."
    : c.chat === "BOT"
      ? "Answer the assistant. Say “I restarted it and it's still down” to be passed to a person, or “that worked” to close the case."
      : c.chat === "WAITING"
        ? c.ownerId
          ? "The case has an owner. Reply as them below, and watch it arrive in the chat."
          : "Nobody suitable is free. Bring someone with the right skill online."
        : c.chat === "LIVE"
          ? "You're talking to both sides now. End the chat from the chat window when you're done."
          : "That's the whole path. Start a new chat to try another problem, such as “I was charged twice”.";
  return (
    <p class="next" role="status">
      <strong>Try this:</strong> {text}
    </p>
  );
}

function CaseCard({ c }: { c: Case }) {
  const owner = desk.team.find((t) => t.id === c.ownerId);
  return (
    <section aria-labelledby="case">
      <div class="title">
        <h2 id="case">{c.subject}</h2>
        <span class={`tag ${c.severity}`}>{SEVERITY[c.severity]}</span>
      </div>
      <dl>
        <Field name="Case">{c.number}</Field>
        <Field name="Customer">{c.customer}</Field>
        <Field name="Category">{c.category ?? "Not set yet"}</Field>
        <Field name="Status">{c.status}</Field>
        <Field name="Owner">{owner?.name ?? "Nobody yet"}</Field>
        <Field name="Chat">{CHAT[c.chat]}</Field>
        <Field name="First response">{firstResponse(c)}</Field>
      </dl>

      {c.summary && (
        <div class="summary">
          <h3>Summary for the agent</h3>
          <p>Issue: {c.summary.issue}</p>
          <p>Tried: {c.summary.tried}</p>
          <p>Mood: {c.summary.mood}</p>
        </div>
      )}

      {owner && c.chat !== "ENDED" && <Reply name={owner.name.split(" ")[0]!} />}

      <h3>Timeline</h3>
      <ol class="timeline">
        {c.timeline.map((t, i) => (
          <li key={i}>
            <time>{t.at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</time> {t.text}
          </li>
        ))}
      </ol>
    </section>
  );
}

function firstResponse(c: Case): string {
  if (c.responded) return "Done";
  const due = desk.firstResponseDue();
  if (!due) return c.chat === "ENDED" ? "Not needed" : "Not counting: the assistant is helping";
  const minutes = Math.max(0, Math.ceil((due.getTime() - Date.now()) / 60_000));
  return minutes >= 120 ? `Due in ${Math.round(minutes / 60)} hours` : `Due in ${minutes} min`;
}

function Field({ name, children }: { name: string; children: preact.ComponentChildren }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Reply({ name }: { name: string }) {
  const [text, setText] = useState("Hi, I've read the chat so far and I'm looking into it now.");
  return (
    <form
      class="reply"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        desk.reply(text.trim());
        setText("");
      }}
    >
      <label>
        Reply as {name}
        <input value={text} onInput={(e) => setText(e.currentTarget.value)} maxLength={500} />
      </label>
      <button disabled={!text.trim()}>Send</button>
    </form>
  );
}

function Routing({ c }: { c: Case }) {
  const { skill, rows } = c.routing!;
  return (
    <section aria-labelledby="routing">
      <h2 id="routing">Why this person</h2>
      <p class="muted">
        {skill ? `This needs ${skill}. ` : "No category, so each person's best skill counts. "}
        Score = 3 × skill level + 2 × free capacity{c.severity === "P1" ? " + 3 for senior people on critical cases" : ""}.
        {minLevel(c.severity, false) > 1 && ` A ${c.severity} case only goes to level ${minLevel(c.severity, false)} or higher.`}
      </p>
      <div class="scroll">
        <table>
          <thead>
            <tr>
              <th>Person</th>
              <th>Level</th>
              <th>Open cases</th>
              <th>Score</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} class={r.chosen ? "chosen" : ""}>
                <td>
                  {r.name} {r.chosen && <span class="tag pick">Chosen</span>}
                </td>
                <td>{r.level || "None"}</td>
                <td>{r.load}</td>
                <td>{r.why ?? r.score!.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
