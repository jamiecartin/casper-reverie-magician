import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { AuthedRequest, JwtPayload } from "../auth/auth.guard.js";

/** The signed-in agent from the verified token: `{ sub, org, role }`. Use behind AuthGuard. */
export const CurrentAgent = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): JwtPayload => ctx.switchToHttp().getRequest<AuthedRequest>().agent,
);

/** Request IP for audit entries. */
export const ClientIp = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => ctx.switchToHttp().getRequest<AuthedRequest>().ip ?? "unknown",
);

/** Parse `?page=` into Prisma skip/take. Pages are 1-based, 50 rows each. */
export function paging(page?: string, size = 50) {
  const n = Math.max(1, Math.min(10_000, Number.parseInt(page ?? "1", 10) || 1));
  return { skip: (n - 1) * size, take: size, page: n, size };
}
