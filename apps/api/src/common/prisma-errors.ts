import { Prisma } from "../generated/prisma/client.js";

/** True when a write failed because it would duplicate a unique value (Postgres 23505 / Prisma P2002). */
export const isUniqueViolation = (err: unknown): boolean =>
  err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
