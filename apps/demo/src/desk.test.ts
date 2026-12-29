import assert from "node:assert/strict";
import { beforeEach, it, mock } from "node:test";
import { Desk } from "./desk.js";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
});

/** Runs a chat, letting the scripted assistant finish after each message. */
async function chat(desk: Desk, ...lines: string[]) {
  for (const [i, line] of lines.entries()) {
    if (i === 0) desk.start("Maria", line);
    else desk.fromCustomer(line);
    mock.timers.tick(1000);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return desk.current!;
}

it("sorts a new chat, with no first-response target while the assistant is helping", async () => {
  const desk = new Desk();
  const c = await chat(desk, "My router is completely down");
  assert.equal(c.category, "Wi-Fi or connection drops");
  assert.equal(c.severity, "P1");
  assert.equal(c.ownerId, null);
  assert.equal(desk.firstResponseDue(), null);
});

it("hands over to the best person and starts the first-response target", async () => {
  const desk = new Desk();
  const c = await chat(desk, "My router is completely down", "Still down after a restart");
  assert.equal(c.ownerId, "lee");
  assert.equal(c.chat, "WAITING");
  assert.equal(desk.firstResponseDue()!.getTime() - c.responseClock!.getTime(), 15 * 60_000);
});

it("waits when nobody suitable is online, then routes when someone comes back", async () => {
  const desk = new Desk();
  desk.setOnline("lee", false);
  desk.setOnline("priya", false);
  const c = await chat(desk, "My router is completely down", "I want a real person");
  assert.equal(c.ownerId, null);
  desk.setOnline("priya", true);
  assert.equal(c.ownerId, "priya");
});

it("closes the case when the customer says it's fixed", async () => {
  const desk = new Desk();
  const c = await chat(desk, "The app shows an error", "That worked, thanks");
  assert.equal(c.status, "Resolved");
  assert.equal(c.chat, "ENDED");
});

it("a reply from the owner joins the chat and counts as the first response", async () => {
  const desk = new Desk();
  const c = await chat(desk, "I was charged twice", "I want a real person");
  desk.reply("Hi, I'm looking into it.");
  assert.equal(c.chat, "LIVE");
  assert.equal(c.responded, true);
  assert.equal(c.messages.at(-1)!.agentName, "Sam");
});
