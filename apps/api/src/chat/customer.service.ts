import { ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { AuditService } from "../audit.service.js";
import { TokenService, type CustomerClaims } from "../auth/tokens.js";
import { isUniqueViolation } from "../common/prisma-errors.js";
import { RateLimit } from "../common/rate-limit.js";
import { escapeHtml, MailService } from "../mail/mail.service.js";
import { PrismaService } from "../prisma.service.js";
import { ChatService, type CapturedDevice } from "./chat.service.js";
import type { CustomerDeviceDto, StartChatDto } from "./widget.dto.js";

const LINK_MINUTES = 15;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Everything the public widget does on a customer's behalf: resolving the organization, checking
 * the embedding site, starting chats, and email-link sign-in.
 */
@Injectable()
export class CustomerService {
  private readonly logger = new Logger(CustomerService.name);
  // Chats started per IP address. Raise it for automated tests, which all come from one address.
  private readonly startLimit = new RateLimit(Number(process.env.CHAT_STARTS_PER_10_MIN) || 10, 10 * 60_000);
  private readonly linkLimitIp = new RateLimit(10, 15 * 60_000); // sign-in links per IP
  private readonly linkLimitEmail = new RateLimit(3, 15 * 60_000); // sign-in links per email

  constructor(
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The organization for a widget request. If the organization lists allowed sites, the request's
   * Origin must be one of them, so other sites can't embed its widget.
   */
  async org(slug: string, origin: string | undefined) {
    const org = await this.prisma.organization.findUnique({
      where: { slug },
      select: { id: true, name: true, slug: true, aiEnabled: true, widgetOrigins: true },
    });
    if (!org) throw new NotFoundException("Unknown organization");
    if (org.widgetOrigins.length && !(origin && org.widgetOrigins.includes(origin))) {
      throw new ForbiddenException("This site is not allowed to use this chat widget");
    }
    return org;
  }

  /** Anonymous visitor: find or create the contact by email, then start the chat (unverified). */
  async startAnonymous(slug: string, origin: string | undefined, dto: StartChatDto, ip: string, userAgent?: string) {
    const org = await this.org(slug, origin);
    this.startLimit.assert(`${org.id}|${ip}`, "Too many chats started. Try again in a few minutes.");
    const contactId = await this.findOrCreateContact(org.id, dto.email, dto.name);
    const started = await this.chat.start({
      organizationId: org.id,
      contactId,
      message: dto.message,
      verified: false,
      userAgent,
      captured: dto.device,
    });
    return {
      ...started,
      visitorToken: await this.tokens.sign("visitor", { sub: started.conversationId, org: org.id, contact: contactId }),
    };
  }

  /** Signed-in customer: chat is verified, and may name one of their devices. */
  async startSignedIn(customer: CustomerClaims, input: { message: string; deviceId?: string; device?: CapturedDevice }, userAgent?: string) {
    const started = await this.chat.start({
      organizationId: customer.org,
      contactId: customer.sub,
      message: input.message,
      verified: true,
      userAgent,
      deviceId: input.deviceId,
      captured: input.deviceId ? undefined : input.device,
    });
    return {
      ...started,
      visitorToken: await this.tokens.sign("visitor", { sub: started.conversationId, org: customer.org, contact: customer.sub }),
    };
  }

  /** A fresh chat token for one of the signed-in customer's open conversations (to resume it). */
  async resumeToken(customer: CustomerClaims, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, organizationId: customer.org, contactId: customer.sub, status: { not: "ENDED" } },
      select: { id: true },
    });
    if (!conv) throw new NotFoundException("Conversation not found");
    return { visitorToken: await this.tokens.sign("visitor", { sub: conv.id, org: customer.org, contact: customer.sub }) };
  }

  // ---------- Email-link sign-in ----------

  /**
   * Emails a single-use link if the email belongs to a contact. Always answers the same way,
   * so the form can't be used to find out who is a customer.
   */
  async requestLink(slug: string, origin: string | undefined, email: string, returnUrl: string, ip: string) {
    const org = await this.org(slug, origin);
    const url = new URL(returnUrl);
    if (org.widgetOrigins.length && !org.widgetOrigins.includes(url.origin)) {
      throw new ForbiddenException("Return address is not an allowed site");
    }
    const okIp = this.linkLimitIp.take(`${org.id}|${ip}`);
    const okEmail = this.linkLimitEmail.take(`${org.id}|${email}`);
    const contact = await this.prisma.contact.findUnique({
      where: { organizationId_email: { organizationId: org.id, email } },
      select: { id: true, firstName: true },
    });
    if (!contact || !okIp || !okEmail) return { sent: true };

    const token = randomBytes(32).toString("base64url");
    await this.prisma.customerLoginToken.create({
      data: {
        organizationId: org.id,
        contactId: contact.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000),
        requestIp: ip,
      },
    });
    url.searchParams.set("crm_login", token);
    const link = url.toString();
    try {
      await this.mail.send({
        to: email,
        subject: `Your sign-in link for ${org.name} support`,
        text: `Hi ${contact.firstName},\n\nUse this link to sign in and see your support cases. It works once and expires in ${LINK_MINUTES} minutes:\n\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
        html: `<p>Hi ${escapeHtml(contact.firstName)},</p><p>Use this link to sign in and see your support cases. It works once and expires in ${LINK_MINUTES} minutes:</p><p><a href="${escapeHtml(link)}">Sign in to ${escapeHtml(org.name)} support</a></p><p style="color:#64748b">If you didn't ask for this, you can ignore this email.</p>`,
      });
    } catch (err) {
      this.logger.error(`Sign-in email to contact ${contact.id} failed`, err as Error);
    }
    await this.audit.record({ organizationId: org.id, action: "customer.login_link_sent", entityType: "contact", entityId: contact.id, ip });
    return { sent: true };
  }

  /** Exchanges a sign-in link token (once) for a 30-day customer session. */
  async verifyLink(slug: string, origin: string | undefined, token: string, ip: string) {
    const org = await this.org(slug, origin);
    const now = new Date();
    // Mark used in the same statement that checks it, so a link can't be used twice concurrently.
    const used = await this.prisma.customerLoginToken.updateMany({
      where: { tokenHash: sha256(token), organizationId: org.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (used.count !== 1) throw new UnauthorizedException("This sign-in link is invalid or has expired");
    const row = await this.prisma.customerLoginToken.findUniqueOrThrow({ where: { tokenHash: sha256(token) }, select: { contactId: true } });
    await this.prisma.contact.update({ where: { id: row.contactId }, data: { lastSignInAt: now } });
    await this.audit.record({ organizationId: org.id, action: "customer.login", entityType: "contact", entityId: row.contactId, ip });
    return {
      customerToken: await this.tokens.sign("customer", { sub: row.contactId, org: org.id }),
      profile: await this.profile({ sub: row.contactId, org: org.id }),
    };
  }

  /** What a signed-in customer sees about themselves. No internal notes or agent details. */
  async profile(customer: CustomerClaims) {
    const c = await this.prisma.contact.findFirst({
      where: { id: customer.sub, organizationId: customer.org },
      select: {
        firstName: true,
        lastName: true,
        email: true,
        devices: { orderBy: { lastSeen: "desc" }, select: { id: true, type: true, make: true, model: true, osName: true, osVersion: true, browser: true } },
        cases: {
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            caseNumber: true,
            subject: true,
            status: true,
            createdAt: true,
            updatedAt: true,
            conversation: { select: { id: true, status: true } },
          },
        },
      },
    });
    if (!c) throw new UnauthorizedException();
    return c;
  }

  async addDevice(customer: CustomerClaims, dto: CustomerDeviceDto) {
    return this.prisma.device.create({
      data: { ...dto, organizationId: customer.org, contactId: customer.sub, source: "CUSTOMER" },
      select: { id: true, type: true, make: true, model: true, osName: true, osVersion: true },
    });
  }

  private async findOrCreateContact(organizationId: string, email: string, name: string): Promise<string> {
    const existing = await this.prisma.contact.findUnique({
      where: { organizationId_email: { organizationId, email } },
      select: { id: true },
    });
    if (existing) return existing.id;
    const [firstName, ...rest] = name.trim().split(/\s+/);
    try {
      const created = await this.prisma.contact.create({
        data: { organizationId, email, firstName: firstName || email, lastName: rest.join(" "), emails: [], phones: [], tags: [], preferredChannel: "chat" },
        select: { id: true },
      });
      return created.id;
    } catch (err) {
      // Two chats from the same new email at once: the other one created it.
      if (isUniqueViolation(err)) {
        return (await this.prisma.contact.findUniqueOrThrow({ where: { organizationId_email: { organizationId, email } }, select: { id: true } })).id;
      }
      throw err;
    }
  }
}
