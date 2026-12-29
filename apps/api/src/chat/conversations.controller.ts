import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { AuthGuard, type JwtPayload } from "../auth/auth.guard.js";
import { CurrentAgent } from "../common/current-agent.js";
import { ChatService } from "./chat.service.js";
import { SendMessageDto } from "./widget.dto.js";

/**
 * Agent-side chat over REST. The console uses the socket for speed; these mirror it for scripts,
 * tests and integrations.
 */
@Controller("conversations")
@UseGuards(AuthGuard)
export class ConversationsController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  inbox(@CurrentAgent() agent: JwtPayload) {
    return this.chat.inbox(agent);
  }

  @Get(":id/messages")
  messages(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string) {
    return this.chat.messagesForAgent(agent, id);
  }

  @Post(":id/join")
  @HttpCode(200)
  join(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string) {
    return this.chat.join(agent, id);
  }

  @Post(":id/messages")
  send(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string, @Body() dto: SendMessageDto) {
    return this.chat.agentMessage(agent, id, dto.body);
  }

  @Post(":id/end")
  @HttpCode(200)
  end(@CurrentAgent() agent: JwtPayload, @Param("id", ParseUUIDPipe) id: string) {
    return this.chat.end(agent.org, id, { agent });
  }
}
