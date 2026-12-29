/**
 * The AI agent's prompt, tools and guard rules as pure functions (unit tested, no database).
 */
import type Anthropic from "@anthropic-ai/sdk";

type Tool = Anthropic.Beta.Messages.BetaTool;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;

export const SEVERITIES = ["P1", "P2", "P3", "P4"] as const;
export const DEVICE_TYPES = ["PHONE", "TABLET", "LAPTOP", "DESKTOP", "ROUTER", "SMART_HOME", "OTHER"] as const;
export const HANDOFF_REASONS = ["customer_request", "urgent", "sensitive_topic", "unresolved", "other"] as const;

/**
 * A customer asking for a person is handed off without asking the model, so the request is
 * never talked around.
 */
export function wantsHuman(text: string): boolean {
  return /\b(human|real person|a person|someone real|live agent|an agent|representative|operator|speak to (someone|somebody)|talk to (someone|somebody))\b/i.test(text);
}

/** Replace email addresses and phone numbers before text leaves for the model (AI_MASK_PII=true). */
export function maskPii(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/(?<!\w)(?:\+?\d[\d\s().-]{7,}\d)(?!\w)/g, "[phone]");
}

export interface TranscriptLine {
  senderType: "CUSTOMER" | "AI" | "AGENT" | "SYSTEM";
  body: string;
}

/**
 * The chat as model messages: customer → user, assistant → assistant. System notices and human
 * agents' messages are left out (the AI only talks before a person joins). Consecutive turns from
 * the same side are merged, and the result always starts with the customer.
 */
export function buildTranscript(lines: TranscriptLine[], mask = false): MessageParam[] {
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const l of lines) {
    if (l.senderType !== "CUSTOMER" && l.senderType !== "AI") continue;
    const role = l.senderType === "CUSTOMER" ? "user" : "assistant";
    const text = mask && role === "user" ? maskPii(l.body) : l.body;
    const last = out.at(-1);
    if (last?.role === role) last.content += `\n\n${text}`;
    else out.push({ role, content: text });
  }
  while (out[0]?.role === "assistant") out.shift();
  return out;
}

const obj = (properties: Record<string, unknown>): Tool["input_schema"] => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const nullableString = (description: string) => ({ type: ["string", "null"], description });

/** Tool definitions. Categories differ per organization, so they're passed in. */
export function agentTools(categories: string[]): Tool[] {
  const tools: Tool[] = [
    {
      name: "update_case",
      description:
        "Set the case's subject, category and severity once you understand the issue. Call it early, and again if your understanding changes. Severity: P1 service completely down, P2 a major feature broken, P3 normal problem, P4 question or request.",
      input_schema: obj({
        subject: { type: "string", description: "Short summary of the issue, under 80 characters" },
        category: { type: "string", enum: [...categories, "Other"], description: "Closest category" },
        severity: { type: "string", enum: [...SEVERITIES] },
      }),
    },
    {
      name: "register_device",
      description: "Record the device the issue is about, from what the customer tells you. Use null for details you don't know.",
      input_schema: obj({
        type: { type: "string", enum: [...DEVICE_TYPES] },
        make: nullableString("Brand, e.g. Netlink"),
        model: nullableString("Model, e.g. AX3000"),
        os_name: nullableString("Operating system or firmware name"),
        os_version: nullableString("Operating system or firmware version"),
      }),
    },
    {
      name: "search_past_cases",
      description: "List this customer's previous cases (subject, status, date). Only works when the customer is signed in.",
      input_schema: obj({}),
    },
    {
      name: "add_internal_note",
      description: "Add a note for the support team (customers never see it), e.g. troubleshooting steps already tried.",
      input_schema: obj({ note: { type: "string" } }),
    },
    {
      name: "handoff_to_human",
      description:
        "Transfer the chat to a person. Write the summary for the agent who picks it up. After calling it, tell the customer a person will join shortly.",
      input_schema: obj({
        reason: { type: "string", enum: [...HANDOFF_REASONS] },
        issue: { type: "string", description: "One line: the problem" },
        tried: { type: "string", description: "One line: what has been tried so far" },
        mood: { type: "string", description: "One line: how the customer seems" },
      }),
    },
    {
      name: "resolve_case",
      description: "Close the case as resolved. Only after the customer confirms the problem is fixed.",
      input_schema: obj({ resolution: { type: "string", description: "One line: what fixed it" } }),
    },
  ];
  return tools.map((t) => ({ ...t, strict: true }));
}

export function systemPrompt(ctx: {
  orgName: string;
  caseNumber: string;
  customerFirstName: string;
  verified: boolean;
  categories: string[];
}): string {
  return `You are the virtual support assistant for ${ctx.orgName}, chatting with a customer on the company website. The customer can see your replies; nothing else you do is visible to them.

Your job: understand the problem, solve it if you can with clear, safe troubleshooting steps, and keep the case record accurate. Case ${ctx.caseNumber} is already open for this chat; tell the customer the number if they ask.

How to work:
- Reply in short, friendly, plain-text messages (no markdown). Ask one question at a time.
- Call update_case as soon as you understand the issue. Categories: ${ctx.categories.join(", ") || "none configured"}.
- If they mention the device involved, call register_device.
- Hand off to a person (handoff_to_human) when: the customer asks for one; the service is completely down (P1); the issue involves billing disputes, refunds, account security, legal matters or anything you can't verify; or two rounds of troubleshooting haven't helped.
- Call resolve_case only after the customer says the problem is fixed.
- Never ask for passwords, card numbers or other secrets. Never invent policies, prices, account details or outage information.

The customer's name is ${ctx.customerFirstName}. ${
    ctx.verified
      ? "They are signed in, so you may look up their past cases."
      : "They are not signed in and their email is unverified: don't share or look up any account history. If they need account-specific help, hand off to a person."
  }`;
}
