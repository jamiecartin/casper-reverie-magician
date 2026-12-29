import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, UnauthorizedException } from "@nestjs/common";
import { bearer, TokenService } from "../auth/tokens.js";
import { ClientIp } from "../common/current-agent.js";
import { RateLimit } from "../common/rate-limit.js";
import { ChatService } from "./chat.service.js";
import { CustomerService } from "./customer.service.js";
import { CustomerDeviceDto, CustomerStartChatDto, RequestLoginDto, SendMessageDto, StartChatDto, VerifyLoginDto } from "./widget.dto.js";

/**
 * Public endpoints the chat widget calls from customers' browsers on any site. CORS is open for
 * /widget/*; each organization can restrict which sites may embed it (organizations.widget_origins).
 * Visitor endpoints take a chat token; customer endpoints take a sign-in session token.
 */
@Controller("widget")
export class WidgetController {
  private readonly messageLimit = new RateLimit(30, 60_000); // per conversation per minute

  constructor(
    private readonly customers: CustomerService,
    private readonly chat: ChatService,
    private readonly tokens: TokenService,
  ) {}

  // ---------- Signed-in customer ----------
  // Declared before the /:org routes: routes match in order, and "me/conversations" would
  // otherwise be read as an organization called "me". ("me" and "conversation" are reserved slugs.)

  @Get("me")
  async me(@Headers("authorization") auth?: string) {
    return this.customers.profile(await this.customer(auth));
  }

  @Post("me/devices")
  async addDevice(@Body() dto: CustomerDeviceDto, @Headers("authorization") auth?: string) {
    return this.customers.addDevice(await this.customer(auth), dto);
  }

  @Post("me/conversations")
  async startSignedIn(@Body() dto: CustomerStartChatDto, @Headers("authorization") auth?: string, @Headers("user-agent") ua?: string) {
    return this.customers.startSignedIn(await this.customer(auth), dto, ua);
  }

  @Post("me/conversations/:id/token")
  @HttpCode(200)
  async resume(@Param("id", ParseUUIDPipe) id: string, @Headers("authorization") auth?: string) {
    return this.customers.resumeToken(await this.customer(auth), id);
  }

  @Get(":org/config")
  async config(@Param("org") slug: string, @Headers("origin") origin?: string) {
    const org = await this.customers.org(slug, origin);
    return { name: org.name, slug: org.slug };
  }

  // ---------- Anonymous visitor ----------

  @Post(":org/conversations")
  start(
    @Param("org") slug: string,
    @Body() dto: StartChatDto,
    @ClientIp() ip: string,
    @Headers("origin") origin?: string,
    @Headers("user-agent") ua?: string,
  ) {
    return this.customers.startAnonymous(slug, origin, dto, ip, ua);
  }

  /** The visitor's current conversation (to restore it after a page reload). */
  @Get("conversation")
  async conversation(@Headers("authorization") auth?: string) {
    const v = await this.visitor(auth);
    return this.chat.forVisitor(v.org, v.sub);
  }

  @Post("conversation/messages")
  async send(@Body() dto: SendMessageDto, @Headers("authorization") auth?: string) {
    const v = await this.visitor(auth);
    this.messageLimit.assert(v.sub, "You're sending messages too quickly.");
    return this.chat.customerMessage(v.org, v.sub, dto.body);
  }

  @Post("conversation/end")
  @HttpCode(200)
  async end(@Headers("authorization") auth?: string) {
    const v = await this.visitor(auth);
    return this.chat.end(v.org, v.sub, { customer: true });
  }

  // ---------- Email-link sign-in ----------

  @Post(":org/login")
  @HttpCode(202)
  requestLogin(@Param("org") slug: string, @Body() dto: RequestLoginDto, @ClientIp() ip: string, @Headers("origin") origin?: string) {
    return this.customers.requestLink(slug, origin, dto.email, dto.returnUrl, ip);
  }

  @Post(":org/login/verify")
  @HttpCode(200)
  verifyLogin(@Param("org") slug: string, @Body() dto: VerifyLoginDto, @ClientIp() ip: string, @Headers("origin") origin?: string) {
    return this.customers.verifyLink(slug, origin, dto.token, ip);
  }

  private visitor(auth?: string) {
    const token = bearer(auth);
    if (!token) throw new UnauthorizedException();
    return this.tokens.verify("visitor", token);
  }

  private customer(auth?: string) {
    const token = bearer(auth);
    if (!token) throw new UnauthorizedException();
    return this.tokens.verify("customer", token);
  }
}
