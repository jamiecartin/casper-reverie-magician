import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { AgentClaims } from "../auth/tokens.js";
import { canChangeOwner } from "../cases/case-rules.js";
import { slaDue } from "../cases/sla.js";
import type { DeviceType } from "../generated/prisma/enums.js";
import { PrismaService } from "../prisma.service.js";
import { RoutingService } from "../routing/routing.service.js";
import { RealtimeService } from "./realtime.service.js";

export const MAX_MESSAGE = 4000;
const ACTIVE = ["WAITING", "BOT", "LIVE"] as const;

/** Browser details the widget captured with the customer's consent. Informational only. */
export interface CapturedDevice {
  type?: DeviceType;
  osName?: string;
  osVersion?: string;
  browser?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderType: "CUSTOMER" | "AI" | "AGENT" | "SYSTEM";
  body: string;
  createdAt: Date;
  agentName: string | null;
}

/** The AI agent, registered at startup (kept as an interface to avoid a circular dependency). */
export interface AiResponder {
  enabledFor(organizationId: string): Promise<boolean>;
  respond(organizationId: string, conversationId: string): void;
}

/** What the AI (or the safety net) tells the agent who takes over. */
export interface HandoffSummary {
  reason: "customer_request" | "urgent" | "sensitive_topic" | "unresolved" | "other";
  issue: string;
  tried: string;
  mood: string;
}

/**
 * Live chat. A chat always belongs to a contact (email is required first) and opens a case right
 * away, so even an abandoned chat leaves a record. Everything is scoped to one organization.
 * Realtime fan-out goes through RealtimeService; this class is also what the sockets call.
 */
@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly routing: RoutingService,
  ) {}

  private ai: AiResponder | null = null;
  setAiResponder(ai: AiResponder) {
    this.ai = ai;
  }

  // ---------- Starting a chat ----------

  async start(opts: {
    organizationId: string;
    contactId: string;
    message: string;
    verified: boolean;
    userAgent?: string;
    captured?: CapturedDevice;
    deviceId?: string;
  }) {
    const body = clean(opts.message);
    const now = new Date();
    // With the AI agent on, it answers first; otherwise the chat waits for a person.
    const withAi = (await this.ai?.enabledFor(opts.organizationId)) ?? false;
    const responseClockFrom = withAi ? null : now;
    const due = await slaDue(this.prisma, opts.organizationId, "P3", { opened: now, responseClock: responseClockFrom });

    const result = await this.prisma.$transaction(async (tx) => {
      let deviceId: string | null = null;
      if (opts.deviceId) {
        const d = await tx.device.findFirst({
          where: { id: opts.deviceId, contactId: opts.contactId, organizationId: opts.organizationId },
          select: { id: true },
        });
        if (!d) throw new BadRequestException("Device not found");
        deviceId = d.id;
      } else if (opts.captured && Object.values(opts.captured).some(Boolean)) {
        // Reuse the device record if this browser/OS combination was seen before.
        const existing = await tx.device.findFirst({
          where: {
            organizationId: opts.organizationId,
            contactId: opts.contactId,
            source: "BROWSER",
            osName: opts.captured.osName ?? null,
            browser: opts.captured.browser ?? null,
          },
          select: { id: true },
        });
        deviceId = existing
          ? (await tx.device.update({ where: { id: existing.id }, data: { lastSeen: now, osVersion: opts.captured.osVersion } })).id
          : (
              await tx.device.create({
                data: { ...opts.captured, organizationId: opts.organizationId, contactId: opts.contactId, source: "BROWSER" },
              })
            ).id;
      }

      const created = await tx.case.create({
        data: {
          organizationId: opts.organizationId,
          contactId: opts.contactId,
          subject: subjectFrom(body),
          description: body,
          source: "CHAT",
          severity: "P3",
          status: "NEW",
          deviceId,
          createdAt: now,
          responseClockFrom,
          firstResponseDueAt: due.firstResponseDueAt,
          dueAt: due.dueAt,
        },
        select: { id: true, caseNumber: true },
      });
      await tx.caseActivity.create({
        data: { organizationId: opts.organizationId, caseId: created.id, type: "STATUS_CHANGE", body: "Case created", data: { to: "NEW", via: "chat" } },
      });
      const conversation = await tx.conversation.create({
        data: {
          organizationId: opts.organizationId,
          contactId: opts.contactId,
          caseId: created.id,
          status: withAi ? "BOT" : "WAITING",
          verified: opts.verified,
          userAgent: opts.userAgent?.slice(0, 500),
          startedAt: now,
          lastMessageAt: now,
        },
        select: { id: true },
      });
      await tx.message.create({
        data: { organizationId: opts.organizationId, conversationId: conversation.id, senderType: "CUSTOMER", body, createdAt: now },
      });
      await tx.message.create({
        data: {
          organizationId: opts.organizationId,
          conversationId: conversation.id,
          senderType: "SYSTEM",
          body: withAi
            ? `Case ${created.caseNumber} opened. You're chatting with our virtual assistant; ask for a person at any time.`
            : `Case ${created.caseNumber} opened. An agent will be with you shortly.`,
          createdAt: new Date(now.getTime() + 1),
        },
      });
      return { conversationId: conversation.id, caseId: created.id, caseNumber: created.caseNumber };
    });

    this.realtime.toOrgAgents(opts.organizationId, "inbox", {
      conversationId: result.conversationId,
      status: withAi ? "BOT" : "WAITING",
      event: "started",
    });
    // The AI answers first and routes on handoff; without it, offer the case to an agent now.
    if (withAi) this.ai!.respond(opts.organizationId, result.conversationId);
    else await this.routing.route(opts.organizationId, result.caseId);
    return result;
  }

  // ---------- Messages ----------

  async customerMessage(organizationId: string, conversationId: string, text: string): Promise<ChatMessage> {
    const conv = await this.activeConversation(organizationId, conversationId);
    const message = await this.prisma.$transaction(async (tx) => {
      const m = await tx.message.create({
        data: { organizationId, conversationId, senderType: "CUSTOMER", body: clean(text) },
      });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: m.createdAt } });
      // A reply from the customer puts a "waiting on customer" case back to work.
      if (conv.case?.status === "WAITING_ON_CUSTOMER") {
        await tx.case.update({ where: { id: conv.case.id }, data: { status: "IN_PROGRESS" } });
        await tx.caseActivity.create({
          data: { organizationId, caseId: conv.case.id, type: "STATUS_CHANGE", data: { from: "WAITING_ON_CUSTOMER", to: "IN_PROGRESS" } },
        });
      }
      return m;
    });
    const event = toEvent(message, null);
    this.realtime.toConversation(conversationId, "message", event);
    this.realtime.toOrgAgents(organizationId, "inbox", { conversationId, status: conv.status, event: "message" });
    if (conv.status === "BOT") this.ai?.respond(organizationId, conversationId);
    return event;
  }

  // ---------- AI agent ----------

  /** A reply from the AI agent. Ignored if a person has taken over in the meantime. */
  async aiMessage(organizationId: string, conversationId: string, text: string): Promise<ChatMessage | null> {
    const conv = await this.prisma.conversation.findFirst({ where: { id: conversationId, organizationId }, select: { status: true } });
    if (conv?.status !== "BOT") return null;
    const m = await this.prisma.$transaction(async (tx) => {
      const created = await tx.message.create({ data: { organizationId, conversationId, senderType: "AI", body: clean(text) } });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: created.createdAt } });
      return created;
    });
    const event = toEvent(m, null);
    this.realtime.toConversation(conversationId, "message", event);
    this.realtime.toOrgAgents(organizationId, "inbox", { conversationId, status: "BOT", event: "message" });
    return event;
  }

  /**
   * The AI hands the chat to a person: summary on the case, customer told, chat back in the
   * waiting queue, and the case routed to the best available agent.
   */
  async handoffToHuman(organizationId: string, conversationId: string, summary: HandoffSummary): Promise<void> {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId },
      select: { status: true, caseId: true },
    });
    if (conv?.status !== "BOT") return;
    const clock = await this.responseClockStart(organizationId, conv.caseId);
    const system = await this.prisma.$transaction(async (tx) => {
      await tx.conversation.update({ where: { id: conversationId }, data: { status: "WAITING" } });
      if (conv.caseId && clock) await tx.case.update({ where: { id: conv.caseId }, data: clock });
      if (conv.caseId) {
        await tx.caseActivity.create({
          data: {
            organizationId,
            caseId: conv.caseId,
            type: "AI_SUMMARY",
            body: `Issue: ${summary.issue || "—"}\nTried: ${summary.tried || "—"}\nMood: ${summary.mood || "—"}`,
            data: { reason: summary.reason },
          },
        });
      }
      return tx.message.create({
        data: { organizationId, conversationId, senderType: "SYSTEM", body: "Connecting you with a member of our team. They'll see this conversation." },
      });
    });
    this.realtime.toConversation(conversationId, "message", toEvent(system, null));
    this.realtime.toConversation(conversationId, "conversation", { id: conversationId, status: "WAITING" });
    this.realtime.toOrgAgents(organizationId, "inbox", { conversationId, status: "WAITING", event: "handoff" });
    if (conv.caseId) await this.routing.route(organizationId, conv.caseId);
  }

  /** The customer confirmed the AI's help fixed it: resolve the case and end the chat. */
  async aiResolve(organizationId: string, conversationId: string, resolution: string): Promise<void> {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId },
      select: { status: true, case: { select: { id: true, status: true } } },
    });
    if (conv?.status !== "BOT" || !conv.case) return;
    const caseId = conv.case.id;
    const from = conv.case.status;
    const system = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.case.update({ where: { id: caseId }, data: { status: "RESOLVED", resolvedAt: now } });
      await tx.caseActivity.create({ data: { organizationId, caseId, type: "STATUS_CHANGE", data: { from, to: "RESOLVED", via: "ai" } } });
      await tx.caseActivity.create({ data: { organizationId, caseId, type: "AI_ACTION", body: `Resolved: ${resolution}`, data: { tool: "resolve_case" } } });
      await tx.conversation.update({ where: { id: conversationId }, data: { status: "ENDED", endedAt: now } });
      return tx.message.create({ data: { organizationId, conversationId, senderType: "SYSTEM", body: "Chat ended. Your case has been resolved." } });
    });
    this.realtime.toConversation(conversationId, "message", toEvent(system, null));
    this.realtime.toConversation(conversationId, "conversation", { id: conversationId, status: "ENDED" });
    this.realtime.toOrgAgents(organizationId, "inbox", { conversationId, status: "ENDED", event: "ended" });
  }

  async agentMessage(agent: AgentClaims, conversationId: string, text: string): Promise<ChatMessage> {
    let conv = await this.activeConversation(agent.org, conversationId);
    // Replying to a waiting chat joins it first.
    if (conv.status !== "LIVE") {
      await this.join(agent, conversationId);
      conv = await this.activeConversation(agent.org, conversationId);
    }
    this.assertMayHandle(agent, conv.case?.ownerId ?? null);

    const message = await this.prisma.$transaction(async (tx) => {
      const m = await tx.message.create({
        data: { organizationId: agent.org, conversationId, senderType: "AGENT", agentId: agent.sub, body: clean(text) },
        include: { agent: { select: { name: true } } },
      });
      await tx.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: m.createdAt } });
      if (conv.case && !conv.case.firstRespondedAt) {
        await tx.case.update({ where: { id: conv.case.id }, data: { firstRespondedAt: m.createdAt } });
      }
      return m;
    });
    const event = toEvent(message, message.agent?.name ?? null);
    this.realtime.toConversation(conversationId, "message", event);
    this.realtime.toOrgAgents(agent.org, "inbox", { conversationId, status: "LIVE", event: "message" });
    return event;
  }

  /** A customer-visible case note: delivered into the case's chat if one is still open. */
  async deliverNote(agent: AgentClaims, caseId: string, text: string): Promise<boolean> {
    const conv = await this.prisma.conversation.findFirst({
      where: { organizationId: agent.org, caseId, status: { in: [...ACTIVE] } },
      select: { id: true },
    });
    if (!conv) return false;
    await this.agentMessage(agent, conv.id, text);
    return true;
  }

  // ---------- Agent actions ----------

  /** Agent picks up a chat: takes the case if unowned, moves it to In progress, tells the customer. */
  async join(agent: AgentClaims, conversationId: string) {
    const conv = await this.activeConversation(agent.org, conversationId);
    if (!conv.case) throw new BadRequestException("This chat has no case");
    const ownerId = conv.case.ownerId;
    if (ownerId && ownerId !== agent.sub && !(agent.role === "LEAD" || agent.role === "ADMIN")) {
      throw new ForbiddenException("Another agent owns this case");
    }
    const me = await this.prisma.agent.findUniqueOrThrow({ where: { id: agent.sub }, select: { name: true } });
    const caseId = conv.case.id;
    const takeOwnership = !ownerId && canChangeOwner({ role: agent.role, actorId: agent.sub, currentOwnerId: null, newOwnerId: agent.sub });
    const moveToInProgress = ["NEW", "ASSIGNED", "REOPENED"].includes(conv.case.status);
    // Taking over from the assistant: from now on the customer is waiting for this agent.
    const clock = conv.status === "BOT" ? await this.responseClockStart(agent.org, caseId) : null;

    const system = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.conversation.update({ where: { id: conversationId }, data: { status: "LIVE" } });
      if (takeOwnership || moveToInProgress || clock) {
        await tx.case.update({
          where: { id: caseId },
          data: { ...clock, ...(takeOwnership ? { ownerId: agent.sub } : {}), ...(moveToInProgress ? { status: "IN_PROGRESS" } : {}) },
        });
      }
      if (takeOwnership) {
        await tx.agent.update({ where: { id: agent.sub }, data: { lastAssignedAt: now } });
        await tx.caseActivity.create({
          data: { organizationId: agent.org, caseId, type: "ASSIGNMENT", actorId: agent.sub, data: { from: null, to: me.name, fromId: null, toId: agent.sub } },
        });
      }
      if (moveToInProgress) {
        await tx.caseActivity.create({
          data: { organizationId: agent.org, caseId, type: "STATUS_CHANGE", actorId: agent.sub, data: { from: conv.case!.status, to: "IN_PROGRESS" } },
        });
      }
      return tx.message.create({
        data: { organizationId: agent.org, conversationId, senderType: "SYSTEM", body: `${firstName(me.name)} joined the chat.` },
      });
    });

    this.realtime.toConversation(conversationId, "message", toEvent(system, null));
    this.realtime.toConversation(conversationId, "conversation", { id: conversationId, status: "LIVE" });
    this.realtime.toOrgAgents(agent.org, "inbox", { conversationId, status: "LIVE", event: "joined" });
    return { conversationId, status: "LIVE" as const };
  }

  /** Either side can end a chat. The case stays open until an agent resolves it. */
  async end(organizationId: string, conversationId: string, by: { agent?: AgentClaims; customer?: true }) {
    const conv = await this.activeConversation(organizationId, conversationId);
    if (by.agent) this.assertMayHandle(by.agent, conv.case?.ownerId ?? null);
    const who = by.agent
      ? firstName((await this.prisma.agent.findUniqueOrThrow({ where: { id: by.agent.sub }, select: { name: true } })).name)
      : "the customer";
    const system = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.conversation.update({ where: { id: conversationId }, data: { status: "ENDED", endedAt: now } });
      return tx.message.create({ data: { organizationId, conversationId, senderType: "SYSTEM", body: `Chat ended by ${who}.` } });
    });
    this.realtime.toConversation(conversationId, "message", toEvent(system, null));
    this.realtime.toConversation(conversationId, "conversation", { id: conversationId, status: "ENDED" });
    this.realtime.toOrgAgents(organizationId, "inbox", { conversationId, status: "ENDED", event: "ended" });
    return { conversationId, status: "ENDED" as const };
  }

  // ---------- Reads ----------

  /** The agent inbox: waiting chats first (oldest first), then live ones by latest message. */
  async inbox(agent: AgentClaims) {
    const rows = await this.prisma.conversation.findMany({
      where: { organizationId: agent.org, status: { in: [...ACTIVE] } },
      orderBy: [{ startedAt: "asc" }],
      take: 200,
      select: {
        id: true,
        status: true,
        verified: true,
        startedAt: true,
        lastMessageAt: true,
        contact: { select: { id: true, firstName: true, lastName: true, email: true } },
        case: { select: { id: true, caseNumber: true, subject: true, severity: true, owner: { select: { id: true, name: true } } } },
        messages: { orderBy: { createdAt: "desc" }, take: 1, where: { senderType: { not: "SYSTEM" } }, select: { body: true, senderType: true, createdAt: true } },
      },
    });
    const items = rows.map(({ messages, ...r }) => ({ ...r, lastMessage: messages[0] ?? null }));
    const waiting = items.filter((i) => i.status === "WAITING");
    const withAi = items.filter((i) => i.status === "BOT");
    const live = items.filter((i) => i.status === "LIVE").sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
    return { waiting, withAi, live, counts: { waiting: waiting.length, withAi: withAi.length, live: live.length } };
  }

  /** Messages for an agent viewing a conversation (must be in their organization). */
  async messagesForAgent(agent: AgentClaims, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({ where: { id: conversationId, organizationId: agent.org }, select: { id: true, status: true } });
    if (!conv) throw new NotFoundException("Conversation not found");
    return { ...conv, messages: await this.messages(conversationId) };
  }

  /** What the widget shows: this conversation only, no internal data. */
  async forVisitor(organizationId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId },
      select: { id: true, status: true, case: { select: { caseNumber: true } } },
    });
    if (!conv) throw new NotFoundException("Conversation not found");
    return { id: conv.id, status: conv.status, caseNumber: conv.case?.caseNumber ?? null, messages: await this.messages(conversationId) };
  }

  // ---------- helpers ----------

  /** The latest 500 messages, oldest first. */
  private async messages(conversationId: string): Promise<ChatMessage[]> {
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: "desc" },
      take: 500,
      include: { agent: { select: { name: true } } },
    });
    return rows.reverse().map((m) => toEvent(m, m.agent?.name ?? null));
  }

  /** Starts the first-response target now, when a chat passes from the assistant to people. */
  private async responseClockStart(organizationId: string, caseId: string | null) {
    const c = caseId && (await this.prisma.case.findUnique({ where: { id: caseId }, select: { severity: true, createdAt: true, responseClockFrom: true } }));
    if (!c || c.responseClockFrom) return null;
    const now = new Date();
    const due = await slaDue(this.prisma, organizationId, c.severity, { opened: c.createdAt, responseClock: now });
    return { responseClockFrom: now, firstResponseDueAt: due.firstResponseDueAt };
  }

  private async activeConversation(organizationId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId },
      select: {
        id: true,
        status: true,
        case: { select: { id: true, status: true, ownerId: true, firstRespondedAt: true } },
      },
    });
    if (!conv) throw new NotFoundException("Conversation not found");
    if (conv.status === "ENDED") throw new BadRequestException("This chat has ended");
    return conv;
  }

  /** Same rule as cases: the owner, or a lead/admin, or anyone if the case is unowned. */
  private assertMayHandle(agent: AgentClaims, ownerId: string | null) {
    if (ownerId && ownerId !== agent.sub && agent.role !== "LEAD" && agent.role !== "ADMIN") {
      throw new ForbiddenException("Another agent owns this case");
    }
  }
}

function clean(text: string): string {
  const body = String(text ?? "").replace(/\r\n/g, "\n").trim();
  if (!body) throw new BadRequestException("Message is empty");
  if (body.length > MAX_MESSAGE) throw new BadRequestException(`Message is longer than ${MAX_MESSAGE} characters`);
  return body;
}

/** First line of the customer's opening message, trimmed to a readable case subject. */
export function subjectFrom(message: string): string {
  const line = message.split("\n").find((l) => l.trim())?.trim() ?? "Chat";
  return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line.length < 3 ? `Chat: ${line}` : line;
}

const firstName = (name: string) => name.split(" ")[0] ?? name;

function toEvent(
  m: { id: string; conversationId: string; senderType: ChatMessage["senderType"]; body: string; createdAt: Date },
  agentName: string | null,
): ChatMessage {
  // Customers see agents by first name only.
  return { id: m.id, conversationId: m.conversationId, senderType: m.senderType, body: m.body, createdAt: m.createdAt, agentName: agentName && firstName(agentName) };
}
