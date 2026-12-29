import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { CorsOptionsCallback } from "@nestjs/common/interfaces/external/cors-options.interface.js";
import type { Request } from "express";
import { AppModule } from "./app.module.js";
import { TokenService } from "./auth/tokens.js";
import { setupChatSockets } from "./chat/chat.sockets.js";
import { ChatService } from "./chat/chat.service.js";
import { RealtimeService } from "./chat/realtime.service.js";
import { PrismaService } from "./prisma.service.js";
import { PresenceService } from "./routing/presence.service.js";

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  throw new Error("JWT_SECRET must be set to at least 16 characters");
}

const consoleOrigins = process.env.CORS_ORIGIN?.split(",").map((s) => s.trim()) ?? [];

const app = await NestFactory.create(AppModule);
app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
// The widget runs on customers' own sites, so /widget/* answers any origin (each organization can
// restrict sites itself). Everything else only answers the console.
app.enableCors((req: Request, cb: CorsOptionsCallback) => {
  const isWidget = req.url.startsWith("/widget");
  cb(null, { origin: isWidget ? true : consoleOrigins.length ? consoleOrigins : false, credentials: false });
});
app.enableShutdownHooks();

// Live chat: Socket.IO on the same port as the API.
const io = app.get(RealtimeService).attach(app.getHttpServer());
setupChatSockets(io, {
  tokens: app.get(TokenService),
  chat: app.get(ChatService),
  prisma: app.get(PrismaService),
  presence: app.get(PresenceService),
});

const port = Number(process.env.API_PORT ?? 4000);
await app.listen(port, "0.0.0.0");
console.log(`API listening on http://localhost:${port}`);
