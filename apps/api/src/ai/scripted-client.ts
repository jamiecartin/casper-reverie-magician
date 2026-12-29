/**
 * A deterministic stand-in for the AI model, used when AI_PROVIDER=scripted so the end-to-end tests can
 * exercise the whole AI flow (tool calls, handoff, resolution, refusal) without an API key, network
 * access or token costs. It is not an AI and must never answer real customers.
 *
 * Script, based on the customer's latest message:
 * - "refuse-test" anywhere      → a refusal (tests the safety-net handoff)
 * - "fixed" / "works now" / ... → resolve_case, then a goodbye
 * - first message of the chat   → update_case (category and severity guessed from keywords), then a question
 * - anything else               → handoff_to_human with a summary, then a handoff message
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { CreateParams, MessagesClient, ModelMessage } from "./ai-client.js";

type Block = ModelMessage["content"][number];

const CATEGORY_HINTS: [RegExp, string][] = [
  [/wi-?fi|internet|router|connection|offline|network/i, "Wi-Fi or connection drops"],
  [/bill|charge|invoice|refund|payment/i, "Billing question"],
  [/password|log ?in|sign ?in|account/i, "Login or password problem"],
  [/crash|bug|app|error/i, "App crash or bug"],
  [/laptop|phone|device|screen|printer|thermostat/i, "Device not working"],
];

export class ScriptedClient implements MessagesClient {
  private n = 0;

  async create(params: CreateParams): Promise<ModelMessage> {
    const msgs = params.messages;
    const last = msgs.at(-1);
    // After a tool result: finish the turn with the text that goes with the tool just used.
    if (last && Array.isArray(last.content) && last.content.some((b) => typeof b === "object" && b.type === "tool_result")) {
      const prev = msgs.at(-2);
      const blocks = (Array.isArray(prev?.content) ? prev.content : []) as Anthropic.Beta.Messages.BetaContentBlockParam[];
      const used = (blocks.find((b) => b.type === "tool_use") as Anthropic.Beta.Messages.BetaToolUseBlockParam | undefined)?.name;
      const text =
        used === "resolve_case"
          ? "Great, I'm glad that's sorted. I've closed your case. Come back any time."
          : used === "handoff_to_human"
            ? "I'm bringing in one of our support specialists. They'll join this chat shortly."
            : "Thanks, I've noted that. Could you tell me what you've already tried?";
      return this.reply([{ type: "text", text, citations: null } as Block]);
    }

    const text = typeof last?.content === "string" ? last.content : "";
    if (/refuse-test/i.test(text)) return this.reply([], "refusal");
    if (/\b(fixed|works now|working now|that worked|solved|all good)\b/i.test(text)) {
      return this.tool("resolve_case", { resolution: "Customer confirmed the suggested steps fixed it." });
    }
    const customerTurns = msgs.filter((m) => m.role === "user" && typeof m.content === "string").length;
    if (customerTurns <= 1) {
      const category = CATEGORY_HINTS.find(([re]) => re.test(text))?.[1] ?? "Other";
      const severity = /\b(down|outage|completely|nothing works)\b/i.test(text) ? "P1" : "P3";
      const subject = text.split("\n")[0]!.slice(0, 80) || "Chat";
      return this.tool("update_case", { subject, category, severity });
    }
    return this.tool("handoff_to_human", {
      reason: "unresolved",
      issue: msgs.find((m) => m.role === "user" && typeof m.content === "string")?.content as string,
      tried: "Basic troubleshooting in chat",
      mood: "Patient",
    });
  }

  private tool(name: string, input: Record<string, unknown>) {
    return this.reply([{ type: "tool_use", id: `toolu_scripted_${++this.n}`, name, input } as Block], "tool_use");
  }

  private reply(content: Block[], stop: ModelMessage["stop_reason"] = "end_turn"): Promise<ModelMessage> {
    return Promise.resolve({
      id: `msg_scripted_${++this.n}`,
      type: "message",
      role: "assistant",
      model: "scripted",
      content,
      stop_reason: stop,
      stop_sequence: null,
      stop_details: stop === "refusal" ? { type: "refusal", category: null, explanation: "scripted refusal" } : null,
      usage: { input_tokens: 0, output_tokens: 0 },
    } as unknown as ModelMessage);
  }
}
