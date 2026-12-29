/**
 * The demo's stand-in for the API and its database: one support desk, one chat at a time, all in
 * memory. The decisions are not stand-ins. It runs the app's own code for the assistant's tool loop
 * script, "does this customer want a person?", who gets the case, and the response targets.
 */
import { agentTools, buildTranscript, systemPrompt, wantsHuman } from "../../api/src/ai/agent-rules.js";
import { ScriptedClient } from "../../api/src/ai/scripted-client.js";
import { deadlines } from "../../api/src/cases/sla.js";
import type { Severity } from "../../api/src/generated/prisma/enums.js";
import { DEFAULT_WEIGHTS, eligible, minLevel, pick, score, type Candidate } from "../../api/src/routing/scoring.js";
import type { ChatMessage, ConversationStatus } from "../../widget/src/api.js";
import { CATEGORY_SKILL, SLA, team, type Skill, type Teammate } from "./data.js";

export interface RoutingRow {
  name: string;
  level: number;
  load: string;
  score: number | null;
  /** Why this person couldn't get the case, or null when they could. */
  why: string | null;
  chosen: boolean;
}

export interface Case {
  number: string;
  customer: string;
  subject: string;
  category: string | null;
  severity: Severity;
  status: "New" | "Assigned" | "In progress" | "Resolved";
  ownerId: string | null;
  opened: Date;
  responseClock: Date | null;
  responded: boolean;
  chat: ConversationStatus;
  summary: { issue: string; tried: string; mood: string } | null;
  routing: { skill: Skill | null; rows: RoutingRow[] } | null;
  timeline: { at: Date; text: string }[];
  messages: ChatMessage[];
}

type Listener = (event: "message" | "conversation", payload: unknown) => void;

const THINKING_MS = 650;

export class Desk {
  team: Teammate[] = team();
  current: Case | null = null;
  private count = 141;
  private messageId = 0;
  private assistant = new ScriptedClient();
  private visitor: Listener | null = null;
  private watchers = new Set<() => void>();

  /** The page redraws on every change. */
  onChange(fn: () => void) {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  }
  /** The widget's live connection. */
  connect(fn: Listener) {
    this.visitor = fn;
    return () => {
      if (this.visitor === fn) this.visitor = null;
    };
  }

  start(name: string, message: string): Case {
    this.count += 1;
    this.current = {
      number: `CS-${new Date().getFullYear()}-${String(this.count).padStart(6, "0")}`,
      customer: name.trim() || "Customer",
      subject: message.split("\n")[0]!.slice(0, 80),
      category: null,
      severity: "P3",
      status: "New",
      ownerId: null,
      opened: new Date(),
      responseClock: null,
      responded: false,
      chat: "BOT",
      summary: null,
      routing: null,
      timeline: [],
      messages: [],
    };
    this.log("Case opened from the chat");
    this.say("CUSTOMER", message);
    this.say("SYSTEM", `Case ${this.current.number} opened. You're chatting with our virtual assistant; ask for a person at any time.`);
    void this.assistantTurn();
    return this.current;
  }

  fromCustomer(text: string): ChatMessage {
    const message = this.say("CUSTOMER", text);
    if (this.current!.chat === "BOT") void this.assistantTurn();
    return message;
  }

  end(by: string) {
    if (!this.current || this.current.chat === "ENDED") return;
    this.say("SYSTEM", `Chat ended by ${by}.`);
    this.setChat("ENDED");
  }

  /** The case's owner writes back, which joins the chat first if needed. */
  reply(text: string) {
    const c = this.current!;
    const owner = this.team.find((t) => t.id === c.ownerId)!;
    const first = owner.name.split(" ")[0]!;
    if (c.chat !== "LIVE") {
      this.say("SYSTEM", `${first} joined the chat.`);
      c.status = "In progress";
      this.setChat("LIVE");
    }
    c.responded = true;
    this.say("AGENT", text, first);
  }

  setOnline(id: string, online: boolean) {
    this.team = this.team.map((t) => (t.id === id ? { ...t, online } : t));
    // Someone coming online picks up a case that was waiting for them.
    if (this.current && !this.current.ownerId && this.current.chat === "WAITING") this.route();
    this.changed();
  }

  firstResponseDue(): Date | null {
    const c = this.current!;
    return deadlines(SLA[c.severity], { opened: c.opened, responseClock: c.responseClock }).firstResponseDueAt;
  }

  // ---------- the assistant ----------

  private async assistantTurn() {
    const c = this.current!;
    await wait(THINKING_MS);
    if (this.current !== c || c.chat !== "BOT") return;

    const last = c.messages.filter((m) => m.senderType === "CUSTOMER").at(-1)!.body;
    if (wantsHuman(last)) return this.handOff({ issue: c.subject, tried: "Chat with the virtual assistant", mood: "Asked for a person" });

    const categories = Object.keys(CATEGORY_SKILL);
    const messages = buildTranscript(c.messages);
    let summary: Case["summary"] = null;
    let resolved = false;
    for (;;) {
      const answer = await this.assistant.create({
        model: "scripted",
        max_tokens: 1000,
        system: systemPrompt({ orgName: "Demo Support Co", caseNumber: c.number, customerFirstName: c.customer, verified: false, categories }),
        tools: agentTools(categories),
        messages,
      });
      const tool = answer.content.find((b) => b.type === "tool_use");
      if (!tool) {
        const text = answer.content.map((b) => (b.type === "text" ? b.text : "")).join("");
        if (text) this.say("AI", text);
        break;
      }
      const input = tool.input as Record<string, string>;
      if (tool.name === "update_case") {
        c.subject = input.subject!;
        c.category = CATEGORY_SKILL[input.category!] ? input.category! : null;
        c.severity = input.severity as Severity;
        this.log(`Assistant set the category to ${c.category ?? "none"} and the severity to ${c.severity}`);
      } else if (tool.name === "handoff_to_human") {
        summary = { issue: input.issue!, tried: input.tried!, mood: input.mood! };
      } else if (tool.name === "resolve_case") {
        resolved = true;
      }
      messages.push({ role: "assistant", content: answer.content }, { role: "user", content: [{ type: "tool_result", tool_use_id: tool.id, content: "Done." }] });
    }
    if (summary) return this.handOff(summary);
    if (resolved) {
      c.status = "Resolved";
      this.log("Customer confirmed the fix; assistant closed the case");
      this.say("SYSTEM", "Chat ended. Your case has been resolved.");
      this.setChat("ENDED");
    }
  }

  private handOff(summary: NonNullable<Case["summary"]>) {
    const c = this.current!;
    c.summary = summary;
    c.responseClock = new Date();
    this.log("Assistant handed the chat to a person");
    this.say("SYSTEM", "Connecting you with a member of our team. They'll see this conversation.");
    this.setChat("WAITING");
    this.route();
  }

  // ---------- routing ----------

  private route() {
    const c = this.current!;
    const skill = c.category ? CATEGORY_SKILL[c.category]! : null;
    const all = this.team.map((t) => ({ t, candidate: toCandidate(t, skill) }));
    const best = pick(all.filter((x) => x.t.online).map((x) => x.candidate), c.severity, DEFAULT_WEIGHTS, { skillName: skill });
    c.routing = {
      skill,
      rows: all
        .map(({ t, candidate }) => ({
          name: t.name,
          level: candidate.level,
          load: `${t.open} of ${t.max}`,
          score: t.online && eligible(candidate, c.severity) ? score(candidate, c.severity, DEFAULT_WEIGHTS) : null,
          why: whyNot(t, candidate, c.severity),
          chosen: best?.agent.id === t.id,
        }))
        .sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.level - a.level),
    };
    if (!best) {
      this.log(`Nobody suitable is free; waiting in the ${skill ?? "general"} queue`);
      return;
    }
    c.ownerId = best.agent.id;
    c.status = "Assigned";
    this.team = this.team.map((t) => (t.id === best.agent.id ? { ...t, open: t.open + 1, lastAssignedAt: new Date() } : t));
    this.log(`Routed to ${best.agent.name}: ${best.reason}`);
  }

  // ---------- helpers ----------

  private say(senderType: ChatMessage["senderType"], body: string, agentName: string | null = null): ChatMessage {
    const message: ChatMessage = { id: `m${++this.messageId}`, conversationId: "demo", senderType, body, createdAt: new Date().toISOString(), agentName };
    this.current!.messages.push(message);
    this.visitor?.("message", message);
    this.changed();
    return message;
  }
  private setChat(status: ConversationStatus) {
    this.current!.chat = status;
    this.visitor?.("conversation", { id: "demo", status });
    this.changed();
  }
  private log(text: string) {
    this.current!.timeline.push({ at: new Date(), text });
    this.changed();
  }
  private changed() {
    for (const fn of this.watchers) fn();
  }
}

function toCandidate(t: Teammate, skill: Skill | null): Candidate {
  const level = skill ? (t.skills[skill] ?? 0) : Math.max(0, ...Object.values(t.skills));
  return { id: t.id, name: t.name, level, open: t.open, max: t.max, lastAssignedAt: t.lastAssignedAt };
}

function whyNot(t: Teammate, c: Candidate, severity: Severity): string | null {
  if (!t.online) return "Offline";
  if (c.level === 0) return "Doesn't have this skill";
  if (c.level < minLevel(severity, false)) return `${severity} needs level ${minLevel(severity, false)} or more`;
  if (c.open >= c.max) return "Full";
  return null;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const desk = new Desk();
