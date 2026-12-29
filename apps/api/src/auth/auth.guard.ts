import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import type { Role } from "../generated/prisma/client.js";
import { bearer, TokenService, type AgentClaims } from "./tokens.js";

/** Claims of a signed-in agent: `sub` = agent id, `org` = organization id (filter tenant data by it). */
export type JwtPayload = AgentClaims;

export type AuthedRequest = Request & { agent: JwtPayload };

const ROLES_KEY = "roles";
/** Restrict a route to some roles, e.g. `@Roles("ADMIN")`. Use together with AuthGuard. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Requires an agent session token (audience "agent"). Customer and visitor tokens are rejected. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const token = bearer(req.headers.authorization);
    if (!token) throw new UnauthorizedException();
    req.agent = await this.tokens.verify("agent", token);

    const allowed = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (allowed && !allowed.includes(req.agent.role)) throw new ForbiddenException();
    return true;
  }
}
