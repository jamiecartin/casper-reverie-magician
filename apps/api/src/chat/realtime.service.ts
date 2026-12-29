import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { createAdapter } from "@socket.io/redis-adapter";
import type { Server as HttpServer } from "node:http";
import { Redis } from "ioredis";
import { Server } from "socket.io";

/** Room names. Agents join their organization's room; both sides join a conversation's room. */
export const rooms = {
  org: (orgId: string) => `org:${orgId}`,
  agent: (agentId: string) => `agent:${agentId}`,
  conversation: (id: string) => `conv:${id}`,
};

/**
 * Owns the Socket.IO server. Two namespaces: /agent (console) and /visitor (widget).
 * With VALKEY_URL set, events fan out across every API instance through Valkey pub/sub.
 * Connection handling and auth live in chat.sockets.ts; this class only sends.
 */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private readonly logger = new Logger(RealtimeService.name);
  private server: Server | null = null;
  private redis: Redis[] = [];

  attach(http: HttpServer): Server {
    // Origins are checked per namespace in chat.sockets.ts, so allow any here.
    this.server = new Server(http, { cors: { origin: true }, serveClient: false, maxHttpBufferSize: 64 * 1024 });
    if (process.env.VALKEY_URL) {
      const pub = new Redis(process.env.VALKEY_URL, { maxRetriesPerRequest: null });
      const sub = pub.duplicate();
      for (const c of [pub, sub]) c.on("error", (err) => this.logger.error(`Valkey: ${err.message}`));
      this.redis = [pub, sub];
      this.server.adapter(createAdapter(pub, sub));
      this.logger.log("Realtime events shared through Valkey");
    }
    return this.server;
  }

  /** To everyone watching a conversation: the visitor's widget and any agents with it open. */
  toConversation(conversationId: string, event: string, payload: unknown) {
    if (!this.server) return;
    const room = rooms.conversation(conversationId);
    this.server.of("/visitor").to(room).emit(event, payload);
    this.server.of("/agent").to(room).emit(event, payload);
  }

  /** To one agent, in every tab they have open (notifications). */
  toAgent(agentId: string, event: string, payload: unknown) {
    this.server?.of("/agent").to(rooms.agent(agentId)).emit(event, payload);
  }

  /** To every connected agent in an organization (inbox updates). */
  toOrgAgents(orgId: string, event: string, payload: unknown) {
    this.server?.of("/agent").to(rooms.org(orgId)).emit(event, payload);
  }

  async onModuleDestroy() {
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    await Promise.all(this.redis.map((c) => c.quit().catch(() => undefined)));
  }
}
