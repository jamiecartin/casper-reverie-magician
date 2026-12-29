import { Body, Controller, Get, HttpCode, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { AuthGuard, type AuthedRequest } from "./auth.guard.js";
import { AuthService } from "./auth.service.js";
import { LoginDto } from "./login.dto.js";
import { TokenService } from "./tokens.js";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly tokens: TokenService,
  ) {}

  @Post("login")
  @HttpCode(200)
  login(@Body() dto: LoginDto, @Req() req: Request) {
    return this.auth.login(dto.email, dto.password, req.ip ?? "unknown");
  }

  @Get("me")
  @UseGuards(AuthGuard)
  me(@Req() req: AuthedRequest) {
    return this.auth.profile(req.agent.sub, req.agent.org);
  }

  /**
   * A 2-minute ticket for opening the agent socket from the browser. The console calls this
   * server-side, so its 8-hour session token never reaches browser JavaScript.
   */
  @Post("socket-token")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async socketToken(@Req() req: AuthedRequest) {
    const { sub, org, role } = req.agent;
    return { token: await this.tokens.sign("agentSocket", { sub, org, role }), expiresIn: 120 };
  }
}
