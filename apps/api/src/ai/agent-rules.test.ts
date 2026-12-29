import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { agentTools, buildTranscript, maskPii, systemPrompt, wantsHuman } from "./agent-rules.js";

describe("wantsHuman", () => {
  it("catches requests for a person", () => {
    for (const t of ["Can I talk to a human?", "I want a real person", "get me an agent please", "Let me speak to someone", "REPRESENTATIVE"]) {
      assert.equal(wantsHuman(t), true, t);
    }
  });
  it("ignores ordinary messages", () => {
    for (const t of ["My router keeps dropping", "The user agent string is wrong", "humanity", "agents of change"]) {
      assert.equal(wantsHuman(t), false, t);
    }
  });
});

describe("maskPii", () => {
  it("hides emails and phone numbers", () => {
    assert.equal(maskPii("Reach me at maria@example.net or +1 (555) 010-1234."), "Reach me at [email] or [phone].");
  });
  it("leaves short numbers and versions alone", () => {
    assert.equal(maskPii("Firmware 2.4.1, error 503"), "Firmware 2.4.1, error 503");
  });
});

describe("buildTranscript", () => {
  it("keeps customer and AI turns, merges repeats, starts with the customer", () => {
    const t = buildTranscript([
      { senderType: "AI", body: "Hello" },
      { senderType: "CUSTOMER", body: "Wi-Fi is down" },
      { senderType: "CUSTOMER", body: "since 7pm" },
      { senderType: "SYSTEM", body: "Case opened" },
      { senderType: "AI", body: "Sorry to hear that" },
    ]);
    assert.deepEqual(t, [
      { role: "user", content: "Wi-Fi is down\n\nsince 7pm" },
      { role: "assistant", content: "Sorry to hear that" },
    ]);
  });
  it("masks only customer text when asked", () => {
    const t = buildTranscript([{ senderType: "CUSTOMER", body: "I'm a@b.co" }], true);
    assert.equal(t[0]?.content, "I'm [email]");
  });
});

describe("agentTools", () => {
  it("uses strict schemas with every property required and the org's categories", () => {
    const tools = agentTools(["Billing question"]);
    for (const t of tools) {
      assert.equal(t.strict, true, t.name);
      const s = t.input_schema as unknown as { properties: object; required: string[]; additionalProperties: boolean };
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
    }
    const update = tools.find((t) => t.name === "update_case")!.input_schema as unknown as { properties: { category: { enum: string[] } } };
    assert.deepEqual(update.properties.category.enum, ["Billing question", "Other"]);
  });
});

describe("systemPrompt", () => {
  it("forbids account history for unverified customers", () => {
    const p = systemPrompt({ orgName: "Acme", caseNumber: "CS-1", customerFirstName: "Ana", verified: false, categories: [] });
    assert.match(p, /unverified/);
    assert.doesNotMatch(p, /may look up their past cases/);
  });
});
