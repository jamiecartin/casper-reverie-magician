import { Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { Role } from "../generated/prisma/enums.js";

/**
 * Every token is signed with the same secret but carries an audience, and every check requires the
 * right one. So a visitor's chat token can never be used as an agent session, and so on.
 */
export const AUDIENCE = {
  /** Agent session for the REST API. Kept server-side by the console (HTTP-only cookie). */
  agent: "agent",
  /** Short-lived ticket the console hands its browser code to open the agent socket. */
  agentSocket: "agent-socket",
  /** One chat conversation, held by the widget. */
  visitor: "visitor",
  /** A signed-in customer (proved their email with a sign-in link). */
  customer: "customer",
} as const;

export interface AgentClaims {
  sub: string; // agent id
  org: string;
  role: Role;
}
export interface VisitorClaims {
  sub: string; // conversation id
  org: string;
  contact: string;
}
export interface CustomerClaims {
  sub: string; // contact id
  org: string;
}

const LIFETIME = { agent: "8h", agentSocket: "2m", visitor: "7d", customer: "30d" } as const;

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  sign(kind: "agent" | "agentSocket", claims: AgentClaims): Promise<string>;
  sign(kind: "visitor", claims: VisitorClaims): Promise<string>;
  sign(kind: "customer", claims: CustomerClaims): Promise<string>;
  sign(kind: keyof typeof AUDIENCE, claims: object): Promise<string> {
    return this.jwt.signAsync({ ...claims }, { audience: AUDIENCE[kind], expiresIn: LIFETIME[kind] });
  }

  verify(kind: "agent" | "agentSocket", token: string): Promise<AgentClaims>;
  verify(kind: "visitor", token: string): Promise<VisitorClaims>;
  verify(kind: "customer", token: string): Promise<CustomerClaims>;
  async verify(kind: keyof typeof AUDIENCE, token: string): Promise<object> {
    try {
      return await this.jwt.verifyAsync(token, { audience: AUDIENCE[kind] });
    } catch {
      throw new UnauthorizedException();
    }
  }
}

/** "Bearer abc" → "abc" */
export const bearer = (header: string | undefined): string | undefined => {
  const [scheme, token] = header?.split(" ") ?? [];
  return scheme === "Bearer" && token ? token : undefined;
};
