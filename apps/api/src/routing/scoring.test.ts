import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_WEIGHTS as W, eligible, matchesRule, pick, score, weightsFrom, type Candidate } from "./scoring.js";

const agent = (over: Partial<Candidate>): Candidate => ({
  id: over.name ?? "a",
  name: "a",
  level: 3,
  open: 0,
  max: 8,
  lastAssignedAt: null,
  ...over,
});

describe("eligibility", () => {
  it("requires level 4 for P1, level 1 otherwise", () => {
    assert.equal(eligible(agent({ level: 3 }), "P1"), false);
    assert.equal(eligible(agent({ level: 4 }), "P1"), true);
    assert.equal(eligible(agent({ level: 1 }), "P3"), true);
    assert.equal(eligible(agent({ level: 0 }), "P4"), false);
  });
  it("respects capacity unless the search is widened", () => {
    const full = agent({ open: 8, max: 8, level: 3 });
    assert.equal(eligible(full, "P3"), false);
    assert.equal(eligible(full, "P3", true), true);
  });
  it("widened search needs level 3", () => {
    assert.equal(eligible(agent({ level: 2 }), "P3", true), false);
  });
});

describe("score", () => {
  it("weighs skill, spare capacity and the senior bonus", () => {
    assert.equal(score(agent({ level: 4, open: 0 }), "P3", W), 3 * 4 + 2);
    assert.equal(score(agent({ level: 4, open: 4 }), "P3", W), 3 * 4 + 1);
    assert.equal(score(agent({ level: 4, open: 0 }), "P1", W), 3 * 4 + 2 + 3);
    assert.equal(score(agent({ level: 3, open: 0 }), "P2", W), 3 * 3 + 2, "no bonus below level 4");
  });
});

describe("pick", () => {
  it("prefers the higher skill", () => {
    const p = pick([agent({ name: "junior", level: 2 }), agent({ name: "senior", level: 5 })], "P3", W, { skillName: "Billing" });
    assert.equal(p?.agent.name, "senior");
    assert.equal(p?.reason, "Billing 5, 0 of 8 open");
  });
  it("spreads load between equally skilled agents", () => {
    const p = pick([agent({ name: "busy", open: 6 }), agent({ name: "free", open: 1 })], "P3", W);
    assert.equal(p?.agent.name, "free");
  });
  it("breaks ties by who waited longest", () => {
    const p = pick(
      [agent({ name: "recent", lastAssignedAt: new Date("2026-12-19T10:00:00Z") }), agent({ name: "waiting", lastAssignedAt: new Date("2026-12-19T08:00:00Z") })],
      "P3",
      W,
    );
    assert.equal(p?.agent.name, "waiting");
  });
  it("returns null when nobody is eligible", () => {
    assert.equal(pick([agent({ level: 2 })], "P1", W), null);
    assert.equal(pick([], "P3", W), null);
  });
});

describe("rules and weights", () => {
  const ctx = { accountTier: "Enterprise", severity: "P2" as const, categoryId: "c1", source: "CHAT" };
  it("matches when every condition holds", () => {
    assert.equal(matchesRule({ accountTier: "Enterprise" }, ctx), true);
    assert.equal(matchesRule({ accountTier: "Enterprise", severity: ["P1", "P2"] }, ctx), true);
    assert.equal(matchesRule({ accountTier: "Standard" }, ctx), false);
    assert.equal(matchesRule({ severity: "P1" }, ctx), false);
    assert.equal(matchesRule(null, ctx), false);
  });
  it("falls back to default weights for missing or bad values", () => {
    assert.deepEqual(weightsFrom({ skill: 5, load: "x", p1Bonus: -1 }), { ...W, skill: 5 });
    assert.deepEqual(weightsFrom(null), W);
  });
});
