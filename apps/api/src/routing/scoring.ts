/**
 * Routing rules as pure functions, so they can be unit tested without a database.
 *
 *   score = skill × level + load × (1 − open / max) + senior bonus (P1/P2, level 4+)
 *
 * Eligible: online (checked by the caller), level ≥ 1 (≥ 4 for P1), and under capacity.
 * When an SLA is breached the search widens: level ≥ 3, capacity ignored.
 * Ties go to whoever has waited longest since their last assignment.
 */
import type { Severity } from "../generated/prisma/enums.js";

export interface Weights {
  skill: number;
  load: number;
  p1Bonus: number;
  p2Bonus: number;
}
export const DEFAULT_WEIGHTS: Weights = { skill: 3, load: 2, p1Bonus: 3, p2Bonus: 2 };

/** Merge an organization's stored weights over the defaults, ignoring anything malformed. */
export function weightsFrom(raw: unknown): Weights {
  const w = { ...DEFAULT_WEIGHTS };
  if (raw && typeof raw === "object") {
    for (const k of Object.keys(w) as (keyof Weights)[]) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) w[k] = v;
    }
  }
  return w;
}

export interface Candidate {
  id: string;
  name: string;
  /** Level in the required skill, or the agent's best skill when none is required. */
  level: number;
  open: number;
  max: number;
  lastAssignedAt: Date | null;
}

export const minLevel = (severity: Severity, widen: boolean) => (widen ? 3 : severity === "P1" ? 4 : 1);

export function eligible(c: Candidate, severity: Severity, widen = false): boolean {
  return c.level >= minLevel(severity, widen) && (widen || c.open < c.max);
}

export function score(c: Candidate, severity: Severity, w: Weights): number {
  const spare = c.max > 0 ? Math.max(0, 1 - c.open / c.max) : 0;
  const bonus = c.level >= 4 ? (severity === "P1" ? w.p1Bonus : severity === "P2" ? w.p2Bonus : 0) : 0;
  return w.skill * c.level + w.load * spare + bonus;
}

export interface Pick {
  agent: Candidate;
  score: number;
  /** Shown on the case timeline, e.g. "Networking 4, 2 of 8 open". */
  reason: string;
}

export function pick(
  candidates: Candidate[],
  severity: Severity,
  w: Weights,
  opts: { widen?: boolean; skillName?: string | null } = {},
): Pick | null {
  const ranked = candidates
    .filter((c) => eligible(c, severity, opts.widen))
    .map((c) => ({ c, s: score(c, severity, w) }))
    .sort(
      (a, b) =>
        b.s - a.s ||
        (a.c.lastAssignedAt?.getTime() ?? 0) - (b.c.lastAssignedAt?.getTime() ?? 0) ||
        a.c.name.localeCompare(b.c.name),
    );
  const best = ranked[0];
  if (!best) return null;
  const skill = opts.skillName ? `${opts.skillName} ${best.c.level}` : `best skill ${best.c.level}`;
  const widened = opts.widen ? "; SLA breached, search widened" : "";
  return { agent: best.c, score: best.s, reason: `${skill}, ${best.c.open} of ${best.c.max} open${widened}` };
}

/** Routing rule conditions. Every key present must match; an empty object matches everything. */
export interface RuleConditions {
  accountTier?: string;
  severity?: Severity | Severity[];
  categoryId?: string;
  source?: string;
}

export function matchesRule(
  conditions: unknown,
  ctx: { accountTier: string | null; severity: Severity; categoryId: string | null; source: string },
): boolean {
  if (!conditions || typeof conditions !== "object") return false;
  const c = conditions as RuleConditions;
  if (c.accountTier !== undefined && c.accountTier !== ctx.accountTier) return false;
  if (c.severity !== undefined && !(Array.isArray(c.severity) ? c.severity : [c.severity]).includes(ctx.severity)) return false;
  if (c.categoryId !== undefined && c.categoryId !== ctx.categoryId) return false;
  if (c.source !== undefined && c.source !== ctx.source) return false;
  return true;
}
