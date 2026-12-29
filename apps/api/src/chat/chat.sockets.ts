import { HttpException, Logger } from "@nestjs/common";
import type { Server, Socket } from "socket.io";
import type { AgentClaims, TokenService, VisitorClaims } from "../auth/tokens.js";
import { RateLimit } from "../common/rate-limit.js";
import type { PrismaService } from "../prisma.service.js";
import type { PresenceService } from "../routing/presence.service.js";
import type { ChatService } from "./chat.service.js";
import { rooms } from "./realtime.service.js";

type Ack = (res: { ok: true; data?: unknown } | { ok: false; error: string }) => void;

/**
 * Socket.IO namespaces:
 * - /agent: the console. Auth with a 2-minute ticket from POST /auth/socket-token, and only from
 *   the console's own origin (CORS_ORIGIN). Joins the organization's room for inbox updates.
 * - /visitor: the widget. Auth with the chat token; origin must be allowed by the organization.
 *   Joins exactly one conversation's room.
 * Every client event answers through an acknowledgement callback: { ok, data } or { ok, error }.
 */
export function setupChatSockets(
  io: Server,
  deps: { tokens: TokenService; chat: ChatService; prisma: PrismaService; presence: PresenceService },
) {
  const logger = new Logger("ChatSockets");
  const consoleOrigins = (process.env.CORS_ORIGIN ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const visitorLimit = new RateLimit(30, 60_000);
  const agentLimit = new RateLimit(120, 60_000);

  // ---------- /agent ----------
  const agents = io.of("/agent");
  agents.use(async (socket, next) => {
    try {
      const origin = socket.handshake.headers.origin;
      if (origin && consoleOrigins.length && !consoleOrigins.includes(origin)) throw new Error("origin not allowed");
      const claims = await deps.tokens.verify("agentSocket", String(socket.handshake.auth?.token ?? ""));
      socket.data.agent = claims;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });
  agents.on("connection", (socket: Socket) => {
    const agent = socket.data.agent as AgentClaims;
    void socket.join([rooms.org(agent.org), rooms.agent(agent.sub)]);
    // Presence: an agent whose console stays closed becomes Away (see PresenceService).
    deps.presence.connected(agent.sub);
    socket.on("disconnect", () => deps.presence.disconnected(agent.org, agent.sub));

    on(socket, "watch", async ({ conversationId }: { conversationId: string }) => {
      const conv = await deps.chat.messagesForAgent(agent, String(conversationId)); // checks organization
      await socket.join(rooms.conversation(conv.id));
      return conv;
    });
    on(socket, "unwatch", async ({ conversationId }: { conversationId: string }) => {
      await socket.leave(rooms.conversation(String(conversationId)));
    });
    on(socket, "join", ({ conversationId }: { conversationId: string }) => deps.chat.join(agent, String(conversationId)));
    on(socket, "end", ({ conversationId }: { conversationId: string }) => deps.chat.end(agent.org, String(conversationId), { agent }));
    on(socket, "message", ({ conversationId, body }: { conversationId: string; body: string }) => {
      if (!agentLimit.take(agent.sub)) throw new HttpException("You're sending messages too quickly.", 429);
      return deps.chat.agentMessage(agent, String(conversationId), String(body ?? ""));
    });
  });

  // ---------- /visitor ----------
  const visitors = io.of("/visitor");
  visitors.use(async (socket, next) => {
    try {
      const claims = await deps.tokens.verify("visitor", String(socket.handshake.auth?.token ?? ""));
      const org = await deps.prisma.organization.findUnique({ where: { id: claims.org }, select: { widgetOrigins: true } });
      const origin = socket.handshake.headers.origin;
      if (!org || (org.widgetOrigins.length && !(origin && org.widgetOrigins.includes(origin)))) throw new Error("origin not allowed");
      socket.data.visitor = claims;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });
  visitors.on("connection", (socket: Socket) => {
    const v = socket.data.visitor as VisitorClaims;
    void socket.join(rooms.conversation(v.sub));

    on(socket, "message", ({ body }: { body: string }) => {
      if (!visitorLimit.take(v.sub)) throw new HttpException("You're sending messages too quickly.", 429);
      return deps.chat.customerMessage(v.org, v.sub, String(body ?? ""));
    });
    on(socket, "end", () => deps.chat.end(v.org, v.sub, { customer: true }));
  });

  /** Register a handler whose result or error goes back through the acknowledgement. */
  function on<T>(socket: Socket, event: string, handler: (payload: T) => Promise<unknown> | unknown) {
    socket.on(event, async (payload: T, ack?: Ack) => {
      try {
        const data = await handler(payload ?? ({} as T));
        ack?.({ ok: true, data });
      } catch (err) {
        const message = err instanceof HttpException ? messageOf(err) : "Something went wrong";
        if (!(err instanceof HttpException)) logger.error(`${event} failed`, err as Error);
        ack?.({ ok: false, error: message });
      }
    });
  }
}

function messageOf(err: HttpException): string {
  const res = err.getResponse();
  if (typeof res === "string") return res;
  const m = (res as { message?: string | string[] }).message;
  return Array.isArray(m) ? m.join(", ") : (m ?? err.message);
}
