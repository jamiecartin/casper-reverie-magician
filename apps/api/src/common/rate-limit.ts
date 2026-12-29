import { HttpException, HttpStatus } from "@nestjs/common";

/**
 * Fixed-window counter: at most `max` hits per key per `windowMs`. In memory, so per API instance;
 * move to Valkey if abuse across several replicas becomes a concern.
 */
export class RateLimit {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  /** Returns false when over the limit. */
  take(key: string): boolean {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      if (this.hits.size > 50_000) this.sweep(now);
      return true;
    }
    entry.count += 1;
    return entry.count <= this.max;
  }

  /** Throws 429 when over the limit. */
  assert(key: string, message = "Too many requests. Try again in a few minutes."): void {
    if (!this.take(key)) throw new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
  }

  private sweep(now: number) {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
