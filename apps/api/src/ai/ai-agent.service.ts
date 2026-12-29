import Anthropic from "@anthropic-ai/sdk";
import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { slaDue } from "../cases/sla.js";
import { ChatService, type AiResponder, type HandoffSummary } from "../chat/chat.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import type { DeviceType, Severity } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma.service.js";
import { aiConfig, createClient, type MessagesClient } from "./ai-client.js";
import { agentTools, buildTranscript, systemPrompt, wantsHuman } from "./agent-rules.js";

type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ToolResult = Anthropic.Beta.Messages.BetaToolResultBlockParam;

/** Model calls per customer message (each tool round is one call). */
const MAX_ROUNDS = 6;

interface Ctx {
  organizationId: string;
  conversationId: string;
  caseId: string;
  caseCreatedAt: Date;
  contactId: string;
  verified: boolean;
  categories: { id: string; name: string }[];
  handoff?: HandoffSummary;
  resolution?: string;
}

/**
 * The AI support agent. It answers chats in BOT status until it hands off to a person or the
 * customer confirms the problem is solved. Tools only touch the chat's own case and customer.
 *
 * Hard rules enforced in code, whatever the model does: a request for a person hands off without
 * asking the model; a refusal, an API failure, a runaway tool loop or more than AI_MAX_TURNS replies
 * also hand off. Every tool call is logged on the case timeline.
 */
@Injectable()
export class AiAgentService implements AiResponder, OnModuleInit {
  private readonly logger = new Logger(AiAgentService.name);
  private readonly cfg = aiConfig();
  private readonly client: MessagesClient | null = createClient(this.cfg);
  /** One turn per conversation at a time; a message arriving mid-turn queues one more turn. */
  private readonly busy = new Map<string, boolean>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
  ) {}

  onModuleInit() {
    this.chat.setAiResponder(this);
    if (this.client) this.logger.log(`AI agent on: ${this.cfg.provider} (${this.cfg.provider === "anthropic" ? this.cfg.model : "test script"})`);
    else this.logger.log("AI agent off (no AI provider configured); chats go straight to people");
  }

  /** What the settings page shows. */
  status() {
    return { configured: !!this.client, provider: this.cfg.provider, model: this.cfg.provider === "anthropic" ? this.cfg.model : null };
  }

  async enabledFor(organizationId: string): Promise<boolean> {
    if (!this.client) return false;
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { aiEnabled: true } });
    return !!org?.aiEnabled;
  }

  /** Answer the latest customer message, in the background. */
  respond(organizationId: string, conversationId: string): void {
    if (this.busy.has(conversationId)) {
      this.busy.set(conversationId, true); // run once more when the current turn ends
      return;
    }
    this.busy.set(conversationId, false);
    void (async () => {
      try {
        do {
          this.busy.set(conversationId, false);
          await this.turn(organizationId, conversationId);
        } while (this.busy.get(conversationId));
      } finally {
        this.busy.delete(conversationId);
      }
    })();
  }

  private async turn(organizationId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId },
      select: {
        status: true,
        verified: true,
        contact: { select: { id: true, firstName: true } },
        case: { select: { id: true, caseNumber: true, createdAt: true, description: true } },
        organization: { select: { name: true } },
        messages: { orderBy: { createdAt: "desc" }, take: 200, select: { senderType: true, body: true } },
      },
    });
    if (!conv || conv.status !== "BOT" || !conv.case) return;
    conv.messages.reverse(); // the latest 200, oldest first
    const firstCustomer = conv.case.description ?? "";
    const lastCustomer = [...conv.messages].reverse().find((m) => m.senderType === "CUSTOMER")?.body ?? "";

    const fallback = (reason: HandoffSummary["reason"], mood: string): HandoffSummary => ({
      reason,
      issue: firstCustomer.slice(0, 300),
      tried: "Chat with the virtual assistant",
      mood,
    });
    if (wantsHuman(lastCustomer)) return this.chat.handoffToHuman(organizationId, conversationId, fallback("customer_request", "Asked for a person"));
    if (conv.messages.filter((m) => m.senderType === "AI").length >= this.cfg.maxTurns) {
      return this.chat.handoffToHuman(organizationId, conversationId, fallback("unresolved", "Long conversation with the assistant"));
    }

    const categories = await this.prisma.category.findMany({ where: { organizationId }, orderBy: { name: "asc" }, select: { id: true, name: true } });
    const ctx: Ctx = {
      organizationId,
      conversationId,
      caseId: conv.case.id,
      caseCreatedAt: conv.case.createdAt,
      contactId: conv.contact.id,
      verified: conv.verified,
      categories,
    };
    const system = systemPrompt({
      orgName: conv.organization.name,
      caseNumber: conv.case.caseNumber,
      customerFirstName: conv.contact.firstName,
      verified: conv.verified,
      categories: categories.map((c) => c.name),
    });
    const tools = agentTools(categories.map((c) => c.name));
    const messages: MessageParam[] = buildTranscript(conv.messages, this.cfg.maskPii);
    if (!messages.length) return;

    try {
      let reply = "";
      for (let round = 0; ; round++) {
        if (round >= MAX_ROUNDS) throw new Error("too many tool rounds");
        const res = await this.client!.create({
          model: this.cfg.model,
          max_tokens: 16000,
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          tools,
          messages,
          output_config: { effort: this.cfg.effort },
          // If the model declines for policy reasons, the API retries on a fallback model in the
          // same call. A refusal that still comes back hands the chat to a person below.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        });
        if (res.stop_reason === "refusal") {
          return await this.chat.handoffToHuman(organizationId, conversationId, fallback("sensitive_topic", "Unknown (assistant declined)"));
        }
        if (res.stop_reason === "max_tokens") throw new Error("reply cut off at max_tokens");

        const toolUses = res.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === "tool_use");
        const text = res.content
          .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === "text")
          .map((b) => b.text)
          .join("\n")
          .trim();
        if (!toolUses.length) {
          reply = text;
          break;
        }
        // Tool round: append the assistant turn unchanged, then one user turn with every result.
        messages.push({ role: "assistant", content: res.content });
        const results: ToolResult[] = [];
        for (const use of toolUses) {
          try {
            results.push({ type: "tool_result", tool_use_id: use.id, content: await this.runTool(ctx, use.name, use.input as Record<string, unknown>) });
          } catch (err) {
            this.logger.warn(`AI tool ${use.name} failed: ${(err as Error).message}`);
            results.push({ type: "tool_result", tool_use_id: use.id, content: `Error: ${(err as Error).message}`, is_error: true });
          }
        }
        messages.push({ role: "user", content: results });
      }

      if (reply) await this.chat.aiMessage(organizationId, conversationId, reply);
      if (ctx.resolution) await this.chat.aiResolve(organizationId, conversationId, ctx.resolution);
      else if (ctx.handoff) await this.chat.handoffToHuman(organizationId, conversationId, ctx.handoff);
      else if (!reply) throw new Error("empty reply");
    } catch (err) {
      const detail = err instanceof Anthropic.APIError ? `API ${err.status ?? "connection"} error` : (err as Error).message;
      this.logger.error(`AI turn failed for conversation ${conversationId}: ${detail}`);
      await this.chat.handoffToHuman(organizationId, conversationId, { ...fallback("other", "Unknown"), tried: `Assistant unavailable (${detail})` });
    }
  }

  private async runTool(ctx: Ctx, name: string, input: Record<string, unknown>): Promise<string> {
    const log = (body: string, data: Prisma.InputJsonValue = {}) =>
      this.prisma.caseActivity.create({
        data: { organizationId: ctx.organizationId, caseId: ctx.caseId, type: "AI_ACTION", body, data: { tool: name, ...(data as object) } },
      });

    switch (name) {
      case "update_case": {
        const subject = String(input.subject ?? "").trim().slice(0, 200);
        const category = ctx.categories.find((c) => c.name === input.category) ?? null;
        const severity = (["P1", "P2", "P3", "P4"] as const).find((s) => s === input.severity);
        const current = await this.prisma.case.findUniqueOrThrow({ where: { id: ctx.caseId }, select: { severity: true } });
        const data: Prisma.CaseUncheckedUpdateInput = { categoryId: category?.id ?? null };
        if (subject.length >= 3) data.subject = subject;
        if (severity && severity !== current.severity) {
          data.severity = severity;
          // Only the resolution target moves here; first response starts when a person is needed.
          const due = await slaDue(this.prisma, ctx.organizationId, severity as Severity, { opened: ctx.caseCreatedAt, responseClock: null });
          data.dueAt = due.dueAt;
        }
        await this.prisma.case.update({ where: { id: ctx.caseId }, data });
        await log(`Set subject "${subject}", category ${category?.name ?? "none"}, severity ${severity ?? current.severity}`, { input: input as Prisma.InputJsonValue });
        return "Case updated.";
      }
      case "register_device": {
        const type = (["PHONE", "TABLET", "LAPTOP", "DESKTOP", "ROUTER", "SMART_HOME", "OTHER"] as const).find((t) => t === input.type) ?? "OTHER";
        const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null);
        const device = await this.prisma.device.create({
          data: {
            organizationId: ctx.organizationId,
            contactId: ctx.contactId,
            source: "CUSTOMER",
            type: type as DeviceType,
            make: str(input.make),
            model: str(input.model),
            osName: str(input.os_name),
            osVersion: str(input.os_version),
          },
          select: { id: true, make: true, model: true },
        });
        await this.prisma.case.updateMany({ where: { id: ctx.caseId, deviceId: null }, data: { deviceId: device.id } });
        await log(`Recorded device: ${[device.make, device.model].filter(Boolean).join(" ") || type.toLowerCase()}`);
        return "Device saved and linked to the case.";
      }
      case "search_past_cases": {
        if (!ctx.verified) return "Not available: the customer isn't signed in, so their history can't be shared.";
        const past = await this.prisma.case.findMany({
          where: { organizationId: ctx.organizationId, contactId: ctx.contactId, id: { not: ctx.caseId } },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: { caseNumber: true, subject: true, status: true, createdAt: true },
        });
        await log(`Looked up ${past.length} past case(s)`);
        return past.length
          ? past.map((c) => `${c.caseNumber} | ${c.subject} | ${c.status} | ${c.createdAt.toISOString().slice(0, 10)}`).join("\n")
          : "No previous cases.";
      }
      case "add_internal_note": {
        const note = String(input.note ?? "").trim().slice(0, 4000);
        if (!note) return "Empty note ignored.";
        await log(note);
        return "Note added.";
      }
      case "handoff_to_human": {
        const reasons = ["customer_request", "urgent", "sensitive_topic", "unresolved", "other"] as const;
        ctx.handoff = {
          reason: reasons.find((r) => r === input.reason) ?? "other",
          issue: String(input.issue ?? "").slice(0, 300),
          tried: String(input.tried ?? "").slice(0, 300),
          mood: String(input.mood ?? "").slice(0, 120),
        };
        return "A person will take over after your reply. Tell the customer someone will join shortly.";
      }
      case "resolve_case": {
        ctx.resolution = String(input.resolution ?? "").slice(0, 500) || "Resolved in chat";
        return "The case will be closed after your reply. Say goodbye.";
      }
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  }
}
