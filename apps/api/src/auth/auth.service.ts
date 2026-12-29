import { Injectable, NotFoundException, UnauthorizedException } from "@nestjs/common";
import argon2 from "argon2";
import { AuditService } from "../audit.service.js";
import { PrismaService } from "../prisma.service.js";
import type { JwtPayload } from "./auth.guard.js";
import { LoginRateLimiter } from "./rate-limiter.js";
import { TokenService } from "./tokens.js";

@Injectable()
export class AuthService {
  // Verified against when the email is unknown, so response time doesn't reveal which emails exist.
  private readonly dummyHash = argon2.hash("not-a-real-password");

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly limiter: LoginRateLimiter,
  ) {}

  async login(rawEmail: string, password: string, ip: string) {
    const email = rawEmail.trim().toLowerCase();
    const limitKey = `${ip}|${email}`;
    this.limiter.assertAllowed(limitKey);

    const agent = await this.prisma.agent.findUnique({ where: { email } });
    const valid = agent
      ? await argon2.verify(agent.passwordHash, password)
      : (await argon2.verify(await this.dummyHash, password), false);

    if (!agent || !valid) {
      this.limiter.recordFailure(limitKey);
      await this.audit.record({
        organizationId: agent?.organizationId ?? null,
        actorId: agent?.id ?? null,
        action: "auth.login_failed",
        metadata: { email },
        ip,
      });
      throw new UnauthorizedException("Invalid email or password");
    }

    this.limiter.reset(limitKey);
    await this.audit.record({ organizationId: agent.organizationId, actorId: agent.id, action: "auth.login", ip });

    const payload: JwtPayload = { sub: agent.id, org: agent.organizationId, role: agent.role };
    return {
      accessToken: await this.tokens.sign("agent", payload),
      agent: await this.profile(agent.id, agent.organizationId),
    };
  }

  async profile(agentId: string, organizationId: string) {
    const agent = await this.prisma.agent.findFirst({
      where: { id: agentId, organizationId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        maxConcurrentCases: true,
        organization: { select: { id: true, name: true, slug: true } },
        skills: { select: { level: true, skill: { select: { name: true } } } },
        _count: { select: { ownedCases: { where: { status: { notIn: ["RESOLVED", "CLOSED"] } } } } },
      },
    });
    if (!agent) throw new NotFoundException();
    const { skills, _count, ...rest } = agent;
    return {
      ...rest,
      openCases: _count.ownedCases,
      skills: skills.map((s) => ({ name: s.skill.name, level: s.level })),
    };
  }
}
