import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allowedNext, canChangeOwner, canTransition } from "./case-rules.js";
import { deadlines } from "./sla.js";

describe("case status", () => {
  it("a closed case must be reopened before work continues", () => {
    assert.deepEqual(allowedNext("CLOSED"), ["REOPENED"]);
    assert.equal(canTransition("CLOSED", "IN_PROGRESS"), false);
    assert.equal(canTransition("REOPENED", "IN_PROGRESS"), true);
  });
  it("saving the same status is not an error", () => {
    assert.equal(canTransition("CLOSED", "CLOSED"), true);
  });
});

describe("who may change the owner", () => {
  const change = (currentOwnerId: string | null, newOwnerId: string | null, role: "AGENT" | "LEAD" = "AGENT") =>
    canChangeOwner({ role, actorId: "me", currentOwnerId, newOwnerId });

  it("agents can take a free case or hand back their own", () => {
    assert.equal(change(null, "me"), true);
    assert.equal(change("me", null), true);
  });
  it("agents can't take a colleague's case or give work to someone else", () => {
    assert.equal(change("other", "me"), false);
    assert.equal(change(null, "other"), false);
    assert.equal(change("me", "other"), false);
  });
  it("leads can assign anyone", () => {
    assert.equal(change("other", "me", "LEAD"), true);
  });
});

describe("deadlines", () => {
  const policy = { firstResponseMinutes: 15, resolutionMinutes: 240 };
  const opened = new Date("2026-01-05T10:00:00Z");

  it("first response waits until the customer needs a person", () => {
    const due = deadlines(policy, { opened, responseClock: null });
    assert.equal(due.firstResponseDueAt, null);
    assert.equal(due.dueAt?.toISOString(), "2026-01-05T14:00:00.000Z");
  });
  it("then counts from the handoff, while resolution still counts from the start", () => {
    const due = deadlines(policy, { opened, responseClock: new Date("2026-01-05T10:20:00Z") });
    assert.equal(due.firstResponseDueAt?.toISOString(), "2026-01-05T10:35:00.000Z");
    assert.equal(due.dueAt?.toISOString(), "2026-01-05T14:00:00.000Z");
  });
  it("no policy means no deadlines", () => {
    assert.deepEqual(deadlines(null, { opened, responseClock: opened }), { firstResponseDueAt: null, dueAt: null });
  });
});
