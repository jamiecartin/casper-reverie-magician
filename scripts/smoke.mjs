#!/usr/bin/env node
// End-to-end smoke test against a running, seeded API.
// Usage: API_URL=http://localhost:4000 SEED_DEMO_PASSWORD=... node scripts/smoke.mjs
// Optional: MAILPIT_URL=http://localhost:8025 to also test customer sign-in links end to end.
// Optional: DATABASE_URL to test SLA escalation (the test moves a case's deadline into the past).
// The AI agent tests run when the API has AI_PROVIDER=scripted (a deterministic stand-in, no API key).
import assert from "node:assert/strict";
import { io } from "socket.io-client";

const API = process.env.API_URL ?? "http://localhost:4000";
const PASSWORD = process.env.SEED_DEMO_PASSWORD;
const MAILPIT = process.env.MAILPIT_URL;
const DATABASE_URL = process.env.DATABASE_URL;
if (!PASSWORD) {
  console.error("Set SEED_DEMO_PASSWORD to the password used when seeding.");
  process.exit(2);
}

const call = async (path, { token, body, method } = {}) => {
  const res = await fetch(API + path, {
    method: method ?? (body ? "POST" : "GET"),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};

const tests = [
  ["health check reports the database up", async () => {
    const r = await call("/health");
    assert.equal(r.status, 200);
    assert.equal(r.json.database, "up");
  }],
  ["wrong password is rejected", async () => {
    const r = await call("/auth/login", { body: { email: "sam@example.com", password: "wrong" } });
    assert.equal(r.status, 401);
  }],
  ["unknown email is rejected the same way", async () => {
    const r = await call("/auth/login", { body: { email: "nobody@example.com", password: "wrong" } });
    assert.equal(r.status, 401);
  }],
  ["malformed login body is rejected", async () => {
    const r = await call("/auth/login", { body: { email: "not-an-email", password: "x", extra: 1 } });
    assert.equal(r.status, 400);
  }],
  ["/auth/me requires a token", async () => {
    assert.equal((await call("/auth/me")).status, 401);
    assert.equal((await call("/auth/me", { token: "garbage" })).status, 401);
  }],
  ["demo agent signs in and sees own profile, skills and organization", async () => {
    const login = await call("/auth/login", { body: { email: "Sam@Example.com ", password: PASSWORD } });
    assert.equal(login.status, 200);
    assert.ok(login.json.accessToken);
    const me = await call("/auth/me", { token: login.json.accessToken });
    assert.equal(me.status, 200);
    assert.equal(me.json.email, "sam@example.com");
    assert.equal(me.json.role, "AGENT");
    assert.equal(me.json.organization.slug, "demo");
    assert.deepEqual(me.json.skills.find((s) => s.name === "Billing"), { name: "Billing", level: 5 });
    assert.equal("passwordHash" in me.json, false);
  }],
  ["agent in the second organization sees only their organization", async () => {
    const login = await call("/auth/login", { body: { email: "admin@northwind.example", password: PASSWORD } });
    assert.equal(login.status, 200);
    const me = await call("/auth/me", { token: login.json.accessToken });
    assert.equal(me.json.organization.slug, "northwind");
    assert.equal(me.json.openCases, 0);
  }],

  ["setup: every demo agent starts offline with default capacity, and chats go to people (AI off)", async () => {
    await resetTeam();
    await setAi(false);
  }],

  // ---------- Contacts, devices, cases, search ----------

  ["contact search finds by partial name and email", async () => {
    const t = await token("sam@example.com");
    const byName = await call("/contacts?q=maria%20lo", { token: t });
    assert.equal(byName.status, 200);
    assert.ok(byName.json.items.some((c) => c.email === "maria.lopez@example.net"));
    const byEmail = await call("/contacts?q=ACME-DENTAL", { token: t });
    assert.ok(byEmail.json.items.some((c) => c.lastName === "Brooks"));
  }],
  ["Contact 360 returns devices, cases, conversations and stats", async () => {
    const t = await token("sam@example.com");
    const maria = await findContact(t, "maria.lopez@example.net");
    const r = await call(`/contacts/${maria.id}`, { token: t });
    assert.equal(r.status, 200);
    assert.ok(r.json.devices.length >= 2);
    assert.ok(r.json.cases.length >= 2);
    assert.ok(r.json.conversations.length >= 1);
    assert.ok(r.json.activity.length >= 1);
    assert.ok(r.json.stats.openCases >= 1);
  }],
  ["duplicate contact email returns 409 with the existing contact", async () => {
    const t = await token("sam@example.com");
    const maria = await findContact(t, "maria.lopez@example.net");
    const r = await call("/contacts", { token: t, body: { firstName: "M", lastName: "L", email: " Maria.Lopez@example.net" } });
    assert.equal(r.status, 409);
    assert.equal(r.json.existingId, maria.id);
  }],
  ["agent creates a case by hand and it appears on the contact's profile", async () => {
    const t = await token("sam@example.com");
    const email = `smoke-${Date.now()}@example.com`;
    const contact = await call("/contacts", { token: t, body: { firstName: "Smoke", lastName: "Test", email, phones: ["+1 555 0199"] } });
    assert.equal(contact.status, 201);
    const device = await call(`/contacts/${contact.json.id}/devices`, { token: t, body: { type: "LAPTOP", make: "Acme", serialNumber: `SMK-${Date.now()}` } });
    assert.equal(device.status, 201);
    assert.equal(device.json.source, "AGENT");

    const created = await call("/cases", {
      token: t,
      body: { contactId: contact.json.id, deviceId: device.json.id, subject: "Laptop will not boot", severity: "P2" },
    });
    assert.equal(created.status, 201);
    assert.match(created.json.caseNumber, /^CS-\d{4}-\d{6}$/);

    const profile = await call(`/contacts/${contact.json.id}`, { token: t });
    const listed = profile.json.cases.find((c) => c.id === created.json.id);
    assert.ok(listed, "case is on the contact profile");
    assert.equal(listed.status, "NEW");
    assert.equal(listed.device.make, "Acme");
    state.caseId = created.json.id;
    state.contactId = contact.json.id;
  }],
  ["new case gets SLA deadlines and a 'created' timeline entry", async () => {
    const t = await token("sam@example.com");
    const c = await call(`/cases/${state.caseId}`, { token: t });
    assert.equal(c.status, 200);
    assert.ok(c.json.firstResponseDueAt && c.json.dueAt);
    const hours = (new Date(c.json.firstResponseDueAt) - new Date(c.json.createdAt)) / 3600_000;
    assert.equal(hours, 1, "P2 first response is 1 hour");
    assert.equal(c.json.activities[0].body, "Case created");
  }],
  ["agent can take an unassigned case but not give it to someone else", async () => {
    const sam = await token("sam@example.com");
    const lookups = await call("/lookups", { token: sam });
    const priya = lookups.json.agents.find((a) => a.name === "Priya Shah");
    const samId = lookups.json.agents.find((a) => a.name === "Sam Rivera").id;
    assert.equal((await call(`/cases/${state.caseId}`, { token: sam, method: "PATCH", body: { ownerId: priya.id } })).status, 403);
    const take = await call(`/cases/${state.caseId}`, { token: sam, method: "PATCH", body: { ownerId: samId } });
    assert.equal(take.status, 200);
    const c = await call(`/cases/${state.caseId}`, { token: sam });
    assert.equal(c.json.status, "ASSIGNED");
    assert.equal(c.json.owner.name, "Sam Rivera");
    const mine = await call("/cases?view=mine", { token: sam });
    assert.ok(mine.json.items.some((x) => x.id === state.caseId));
    state.priyaId = priya.id;
  }],
  ["lead can reassign; the timeline records who it moved between", async () => {
    const lead = await token("lead@example.com");
    const r = await call(`/cases/${state.caseId}`, { token: lead, method: "PATCH", body: { ownerId: state.priyaId } });
    assert.equal(r.status, 200);
    const c = await call(`/cases/${state.caseId}`, { token: lead });
    const last = c.json.activities.filter((a) => a.type === "ASSIGNMENT").at(-1);
    assert.deepEqual([last.data.from, last.data.to], ["Sam Rivera", "Priya Shah"]);
  }],
  ["severity change moves the deadline; status rules are enforced", async () => {
    const t = await token("priya@example.com");
    const before = (await call(`/cases/${state.caseId}`, { token: t })).json;
    assert.equal((await call(`/cases/${state.caseId}`, { token: t, method: "PATCH", body: { severity: "P1" } })).status, 200);
    const after = (await call(`/cases/${state.caseId}`, { token: t })).json;
    assert.ok(new Date(after.dueAt) < new Date(before.dueAt), "P1 deadline is sooner");

    assert.equal((await call(`/cases/${state.caseId}`, { token: t, method: "PATCH", body: { status: "CLOSED" } })).status, 200);
    const closed = (await call(`/cases/${state.caseId}`, { token: t })).json;
    assert.ok(closed.resolvedAt);
    assert.deepEqual(closed.allowedStatuses, ["REOPENED"]);
    assert.equal((await call(`/cases/${state.caseId}`, { token: t, method: "PATCH", body: { status: "IN_PROGRESS" } })).status, 400);
    assert.equal((await call(`/cases/${state.caseId}`, { token: t, method: "PATCH", body: { status: "REOPENED" } })).status, 200);
    assert.equal((await call(`/cases/${state.caseId}`, { token: t })).json.resolvedAt, null);
  }],
  ["internal notes land on the timeline", async () => {
    const t = await token("priya@example.com");
    const r = await call(`/cases/${state.caseId}/notes`, { token: t, body: { body: "Asked customer for BIOS version." } });
    assert.equal(r.status, 201);
    const c = await call(`/cases/${state.caseId}`, { token: t });
    const note = c.json.activities.at(-1);
    assert.equal(note.body, "Asked customer for BIOS version.");
    assert.equal(note.isInternal, true);
    assert.equal(note.actor.name, "Priya Shah");
  }],
  ["a device from another contact can't be attached to a case", async () => {
    const t = await token("sam@example.com");
    const maria = await call(`/contacts/${(await findContact(t, "maria.lopez@example.net")).id}`, { token: t });
    const r = await call(`/cases/${state.caseId}`, { token: t, method: "PATCH", body: { deviceId: maria.json.devices[0].id } });
    assert.equal(r.status, 400);
  }],
  ["global search finds contacts, cases by number, and devices by serial", async () => {
    const t = await token("sam@example.com");
    const c = (await call(`/cases/${state.caseId}`, { token: t })).json;
    const byNumber = await call(`/search?q=${c.caseNumber.toLowerCase()}`, { token: t });
    assert.ok(byNumber.json.cases.some((x) => x.id === state.caseId));
    const bySerial = await call("/search?q=nl-ax3", { token: t });
    assert.ok(bySerial.json.devices.some((d) => d.contact.firstName === "Maria"));
    const byPhone = await call(`/search?q=${encodeURIComponent("+1 555 0101")}`, { token: t });
    assert.ok(byPhone.json.contacts.some((x) => x.firstName === "Maria"));
  }],
  ["another organization can't see or change any of it", async () => {
    const nw = await token("admin@northwind.example");
    const sam = await token("sam@example.com");
    const maria = await findContact(sam, "maria.lopez@example.net");
    assert.equal((await call(`/contacts/${maria.id}`, { token: nw })).status, 404);
    assert.equal((await call(`/cases/${state.caseId}`, { token: nw })).status, 404);
    assert.equal((await call(`/cases/${state.caseId}`, { token: nw, method: "PATCH", body: { status: "CLOSED" } })).status, 404);
    assert.equal((await call(`/cases/${state.caseId}/notes`, { token: nw, body: { body: "x" } })).status, 404);
    assert.equal((await call(`/contacts/${maria.id}/devices`, { token: nw, body: { make: "x" } })).status, 404);
    assert.equal((await call("/cases", { token: nw, body: { contactId: maria.id, subject: "Sneaky case" } })).status, 400);
    const search = await call("/search?q=CS-", { token: nw });
    assert.equal(search.json.cases.length, 0);
    const all = await call("/cases?view=all", { token: nw });
    assert.equal(all.json.total, 0);

    // The same email can exist as a separate contact in each organization
    // (201 the first time this runs, 409 pointing at Northwind's own copy after that).
    const dup = await call("/contacts", { token: nw, body: { firstName: "Maria", lastName: "Lopez", email: "maria.lopez@example.net" } });
    assert.ok([201, 409].includes(dup.status));
    assert.notEqual(dup.json.id ?? dup.json.existingId, maria.id);
    const list = await call("/contacts?q=maria", { token: nw });
    assert.ok(list.json.items.every((c) => c.id !== maria.id), "Northwind never sees Demo's Maria");
  }],
  // ---------- Live chat, widget, customer sign-in ----------

  ["widget config is public; unknown organizations 404", async () => {
    const r = await call("/widget/demo/config");
    assert.equal(r.status, 200);
    assert.equal(r.json.name, "Demo Support Co");
    assert.equal((await call("/widget/no-such-org/config")).status, 404);
  }],
  ["a visitor starts a chat: contact, case and captured device are created", async () => {
    const email = `visitor-${Date.now()}@example.com`;
    const r = await call("/widget/demo/conversations", {
      body: { name: "Vera Visitor", email, message: "My router reboots every hour\nIt started yesterday", device: { type: "DESKTOP", osName: "macOS", osVersion: "15.2", browser: "Chrome 142" } },
    });
    assert.equal(r.status, 201);
    assert.match(r.json.caseNumber, /^CS-\d{4}-\d{6}$/);
    Object.assign(chat, { visitorToken: r.json.visitorToken, conversationId: r.json.conversationId, caseId: r.json.caseId, email });

    const t = await token("priya@example.com");
    const c = (await call(`/cases/${chat.caseId}`, { token: t })).json;
    assert.equal(c.subject, "My router reboots every hour");
    assert.equal(c.source, "CHAT");
    assert.equal(c.conversation.status, "WAITING");
    assert.equal(c.conversation.verified, false);
    assert.equal(c.device.source, "BROWSER");
    assert.equal(c.device.browser, "Chrome 142");
    assert.equal(c.contact.email, email);
    const inbox = (await call("/conversations", { token: t })).json;
    assert.ok(inbox.waiting.some((i) => i.id === chat.conversationId));
  }],
  ["chat requires an email; tokens can't be used for the wrong thing", async () => {
    const noEmail = await call("/widget/demo/conversations", { body: { name: "X", message: "hi" } });
    assert.equal(noEmail.status, 400);
    assert.equal((await call("/auth/me", { token: chat.visitorToken })).status, 401, "visitor token is not an agent session");
    const agent = await token("priya@example.com");
    assert.equal((await call("/widget/conversation", { token: agent })).status, 401, "agent session is not a visitor token");
    assert.equal((await call("/widget/me", { token: chat.visitorToken })).status, 401, "visitor token is not a customer session");
  }],
  ["live chat: visitor and agent exchange messages in real time; transcript lands on the case", async () => {
    const agentToken = await token("priya@example.com");
    const ticket = (await call("/auth/socket-token", { token: agentToken, body: {} })).json.token;
    const agent = await connect("/agent", ticket, "http://localhost:3000");
    const visitor = await connect("/visitor", chat.visitorToken);
    try {
      const watched = await ack(agent, "watch", { conversationId: chat.conversationId });
      assert.ok(watched.messages.length >= 2);

      // Visitor → agent
      const gotByAgent = waitFor(agent, "message", (m) => m.body === "Are you there?");
      const inboxEvent = waitFor(agent, "inbox", (e) => e.conversationId === chat.conversationId && e.event === "message");
      await ack(visitor, "message", { body: "Are you there?" });
      assert.equal((await gotByAgent).senderType, "CUSTOMER");
      await inboxEvent;

      // Agent joins → visitor told, chat goes live
      const joinedMsg = waitFor(visitor, "message", (m) => m.senderType === "SYSTEM" && /joined the chat/.test(m.body));
      const live = waitFor(visitor, "conversation", (e) => e.status === "LIVE");
      await ack(agent, "join", { conversationId: chat.conversationId });
      assert.match((await joinedMsg).body, /^Priya joined/);
      await live;

      // Agent → visitor (first name only)
      const gotByVisitor = waitFor(visitor, "message", (m) => m.senderType === "AGENT");
      await ack(agent, "message", { conversationId: chat.conversationId, body: "Hi Vera, let's take a look." });
      const m = await gotByVisitor;
      assert.equal(m.agentName, "Priya");

      // A customer-visible case note is delivered into the chat too.
      const noteInChat = waitFor(visitor, "message", (x) => x.body === "Try a firmware update.");
      const note = await call(`/cases/${chat.caseId}/notes`, { token: agentToken, body: { body: "Try a firmware update.", isInternal: false } });
      assert.equal(note.json.deliveredToChat, true);
      await noteInChat;
    } finally {
      agent.close();
      visitor.close();
    }
    const c = (await call(`/cases/${chat.caseId}`, { token: agentToken })).json;
    assert.equal(c.owner.name, "Priya Shah", "joining took the case");
    assert.equal(c.status, "IN_PROGRESS");
    assert.ok(c.firstRespondedAt, "first response recorded");
    const bodies = c.conversation.messages.map((x) => `${x.senderType}:${x.body}`);
    for (const want of ["CUSTOMER:My router reboots every hour\nIt started yesterday", "CUSTOMER:Are you there?", "AGENT:Hi Vera, let's take a look.", "AGENT:Try a firmware update."]) {
      assert.ok(bodies.includes(want), `transcript has ${JSON.stringify(want)}`);
    }
  }],
  ["the widget restores the conversation after a page reload", async () => {
    const r = await call("/widget/conversation", { token: chat.visitorToken });
    assert.equal(r.status, 200);
    assert.equal(r.json.status, "LIVE");
    assert.ok(r.json.messages.some((m) => m.body === "Are you there?"));
    assert.equal(JSON.stringify(r.json).includes("@example.com"), false, "no agent emails exposed");
  }],
  ["sockets reject wrong tokens and the wrong console origin", async () => {
    await assert.rejects(connect("/agent", chat.visitorToken, "http://localhost:3000"), /unauthorized/);
    const ticket = (await call("/auth/socket-token", { token: await token("priya@example.com"), body: {} })).json.token;
    await assert.rejects(connect("/visitor", ticket), /unauthorized/);
    await assert.rejects(connect("/agent", ticket, "https://evil.example"), /unauthorized/);
  }],
  ["another organization can't see or act on the chat", async () => {
    const nw = await token("admin@northwind.example");
    assert.equal((await call(`/conversations/${chat.conversationId}/messages`, { token: nw })).status, 404);
    assert.equal((await call(`/conversations/${chat.conversationId}/join`, { token: nw, body: {} })).status, 404);
    const inbox = (await call("/conversations", { token: nw })).json;
    assert.ok(!inbox.waiting.concat(inbox.live).some((i) => i.id === chat.conversationId));
    const ticket = (await call("/auth/socket-token", { token: nw, body: {} })).json.token;
    const s = await connect("/agent", ticket, "http://localhost:3000");
    try {
      await assert.rejects(ack(s, "watch", { conversationId: chat.conversationId }), /not found/i);
    } finally {
      s.close();
    }
  }],
  ["either side can end the chat; the case stays open", async () => {
    const end = await call("/widget/conversation/end", { token: chat.visitorToken, body: {} });
    assert.equal(end.status, 200);
    const after = await call("/widget/conversation/messages", { token: chat.visitorToken, body: { body: "hello?" } });
    assert.equal(after.status, 400);
    const c = (await call(`/cases/${chat.caseId}`, { token: await token("priya@example.com") })).json;
    assert.equal(c.conversation.status, "ENDED");
    assert.equal(c.status, "IN_PROGRESS");
  }],
  ["customer sign-in: link request never reveals whether the email exists", async () => {
    const known = await call("/widget/demo/login", { body: { email: "maria.lopez@example.net", returnUrl: "http://localhost:4000/widget/demo" } });
    const unknown = await call("/widget/demo/login", { body: { email: `nobody-${Date.now()}@example.com`, returnUrl: "http://localhost:4000/widget/demo" } });
    assert.equal(known.status, 202);
    assert.deepEqual(unknown.json, known.json);
    assert.equal((await call("/widget/demo/login/verify", { body: { token: "x".repeat(43) } })).status, 401);
  }],
  ["customer sign-in link works once; signed-in chats are verified", async () => {
    if (!MAILPIT) return skip("set MAILPIT_URL to read the emailed link");
    await fetch(`${MAILPIT}/api/v1/messages`, { method: "DELETE" });
    // Sign in as the visitor this run created, so repeated runs don't pile data onto seeded customers.
    const sent = await call("/widget/demo/login", { body: { email: chat.email, returnUrl: "http://localhost:4000/widget/demo?x=1" } });
    assert.equal(sent.status, 202);
    const link = await mailLink(chat.email);
    assert.match(link, /^http:\/\/localhost:4000\/widget\/demo\?x=1&crm_login=/);
    const loginToken = new URL(link).searchParams.get("crm_login");

    const v = await call("/widget/demo/login/verify", { body: { token: loginToken } });
    assert.equal(v.status, 200);
    assert.equal(v.json.profile.firstName, "Vera");
    assert.ok(v.json.profile.cases.length >= 1);
    assert.equal((await call("/widget/demo/login/verify", { body: { token: loginToken } })).status, 401, "link is single-use");

    const customer = v.json.customerToken;
    assert.equal((await call("/auth/me", { token: customer })).status, 401, "customer session is not an agent session");
    const device = await call("/widget/me/devices", { token: customer, body: { type: "TABLET", make: "Galaxy", model: "Tab S9" } });
    assert.equal(device.status, 201);
    const started = await call("/widget/me/conversations", { token: customer, body: { message: "Tablet won't charge", deviceId: device.json.id } });
    assert.equal(started.status, 201);
    const c = (await call(`/cases/${started.json.caseId}`, { token: await token("priya@example.com") })).json;
    assert.equal(c.conversation.verified, true);
    assert.equal(c.device.make, "Galaxy");
    assert.equal(c.device.source, "CUSTOMER");
    const resumed = await call(`/widget/me/conversations/${started.json.conversationId}/token`, { token: customer, body: {} });
    assert.equal(resumed.status, 200);
    await call("/widget/conversation/end", { token: resumed.json.visitorToken, body: {} });
  }],
  // ---------- Routing, presence, SLA escalation, team board ----------

  ["the team board is for leads; routing settings are for admins", async () => {
    assert.equal((await call("/team", { token: await token("sam@example.com") })).status, 403);
    assert.equal((await call("/admin/routing", { token: await token("sam@example.com") })).status, 403);
    assert.equal((await call("/team", { token: await token("lead@example.com") })).status, 200);
    assert.equal((await call("/admin/routing", { token: await token("lead@example.com") })).status, 403);
    assert.equal((await call("/admin/routing", { token: await token("admin@example.com") })).status, 200);
  }],
  ["with nobody online, a new case waits in its skill's queue", async () => {
    await resetTeam();
    const t = await token("sam@example.com");
    const contact = await newContact(t);
    const r = await call("/cases", { token: t, body: { contactId: contact, subject: "Mesh node keeps dropping", categoryId: await categoryId("Wi-Fi or connection drops") } });
    assert.equal(r.status, 201);
    assert.equal(r.json.routedTo, null);
    assert.equal(r.json.queue.name, "Networking queue");
    const c = (await call(`/cases/${r.json.id}`, { token: t })).json;
    assert.equal(c.status, "NEW");
    assert.ok(c.activities.some((a) => a.body === "No agent available; waiting in Networking queue."));
    route.waitingCase = r.json.id;
  }],
  ["an agent coming online picks up waiting cases, with the reason on the timeline", async () => {
    const priya = await token("priya@example.com");
    const r = await call("/me/status", { token: priya, method: "PATCH", body: { status: "ONLINE" } });
    assert.equal(r.status, 200);
    assert.ok(r.json.routed >= 1);
    const c = (await call(`/cases/${route.waitingCase}`, { token: priya })).json;
    assert.equal(c.owner.name, "Priya Shah");
    assert.equal(c.status, "ASSIGNED");
    const a = c.activities.find((x) => x.type === "ASSIGNMENT" && x.data.via === "routing" && x.data.to);
    assert.match(a.data.reason, /^Networking 4, \d+ of 100 open$/);
    const n = (await call("/notifications", { token: priya })).json;
    const mine = n.items.find((x) => x.caseId === route.waitingCase);
    assert.equal(mine?.type, "CASE_ASSIGNED");
    assert.equal(mine.readAt, null);
  }],
  ["a P1 goes to the most senior online agent", async () => {
    await setStatus("Lee Lead", "ONLINE");
    const t = await token("sam@example.com");
    const r = await call("/cases", { token: t, body: { contactId: await newContact(t), subject: "Whole office offline", severity: "P1", categoryId: await categoryId("Wi-Fi or connection drops") } });
    assert.equal(r.json.routedTo?.name, "Lee Lead", "Networking 5 + P1 bonus beats Priya's 4");
  }],
  ["a P1 waits rather than go to an agent below skill level 4", async () => {
    await setStatus("Lee Lead", "OFFLINE");
    await setStatus("Casey Nguyen", "ONLINE");
    const t = await token("sam@example.com");
    const hw = await categoryId("Device not working");
    const p1 = await call("/cases", { token: t, body: { contactId: await newContact(t), subject: "Server rack down", severity: "P1", categoryId: hw } });
    assert.equal(p1.json.routedTo, null, "Priya is Hardware 3, Casey Hardware 2");
    assert.equal(p1.json.queue.name, "Hardware queue");
    const p3 = await call("/cases", { token: t, body: { contactId: await newContact(t), subject: "Laptop fan noisy", severity: "P3", categoryId: hw } });
    assert.equal(p3.json.routedTo?.name, "Priya Shah", "Hardware 3 beats Hardware 2");
  }],
  ["a full agent is skipped", async () => {
    const admin = await token("admin@example.com");
    const priya = await agentId("Priya Shah");
    const open = (await call("/team", { token: await token("lead@example.com") })).json.agents.find((a) => a.id === priya).openCases;
    assert.equal((await call(`/admin/agents/${priya}`, { token: admin, method: "PATCH", body: { maxConcurrentCases: Math.max(1, open) } })).status, 200);
    const t = await token("sam@example.com");
    const r = await call("/cases", { token: t, body: { contactId: await newContact(t), subject: "Monitor flickers", categoryId: await categoryId("Device not working") } });
    assert.equal(r.json.routedTo?.name, "Casey Nguyen");
    await call(`/admin/agents/${priya}`, { token: admin, method: "PATCH", body: { maxConcurrentCases: 100 } });
  }],
  ["a new chat is offered to an online agent right away", async () => {
    const r = await call("/widget/demo/conversations", { body: { name: "Rory Router", email: `rory-${Date.now()}@example.com`, message: "Is there an outage?" } });
    assert.equal(r.status, 201);
    const c = (await call(`/cases/${r.json.caseId}`, { token: await token("lead@example.com") })).json;
    assert.ok(["Priya Shah", "Casey Nguyen"].includes(c.owner?.name), `owner was ${c.owner?.name}`);
    await call("/widget/conversation/end", { token: r.json.visitorToken, body: {} });
  }],
  ["SLA: 75% used warns the lead; a missed target alerts and widens the search", async () => {
    if (!DATABASE_URL) return skip("set DATABASE_URL to move a deadline into the past");
    const { default: pg } = await import("pg");
    const db = new pg.Client({ connectionString: DATABASE_URL });
    await db.connect();
    try {
      await resetTeam();
      const admin = await token("admin@example.com");
      const lead = await token("lead@example.com");
      const leeId = await agentId("Lee Lead");
      // Lee is online but full, so normal routing skips him (Sam, Billing 5, is offline).
      const leeOpen = (await call("/team", { token: lead })).json.agents.find((a) => a.id === leeId).openCases;
      await call(`/admin/agents/${leeId}`, { token: admin, method: "PATCH", body: { maxConcurrentCases: Math.max(1, leeOpen) } });
      await setStatus("Lee Lead", "ONLINE");
      const t = await token("sam@example.com");
      const r = await call("/cases", { token: t, body: { contactId: await newContact(t), subject: "Invoice shows wrong plan", severity: "P2", categoryId: await categoryId("Billing question") } });
      assert.equal(r.json.routedTo, null);
      const id = r.json.id;

      // 50 of 60 minutes used → warning.
      await db.query(`UPDATE cases SET response_clock_from = (now() AT TIME ZONE 'UTC') - interval '50 minutes', first_response_due_at = (now() AT TIME ZONE 'UTC') + interval '10 minutes' WHERE id = $1`, [id]);
      assert.equal((await call("/admin/sla/sweep", { token: admin, body: {} })).json.ran, true);
      let notes = (await call("/notifications", { token: lead })).json.items.filter((n) => n.caseId === id);
      assert.ok(notes.some((n) => n.type === "SLA_WARNING"), "lead warned");

      // Past due → breach, and the widened search ignores capacity: Lee (Billing 3) gets it.
      await db.query(`UPDATE cases SET first_response_due_at = (now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE id = $1`, [id]);
      await call("/admin/sla/sweep", { token: admin, body: {} });
      notes = (await call("/notifications", { token: lead })).json.items.filter((n) => n.caseId === id);
      assert.ok(notes.some((n) => n.type === "SLA_BREACHED"), "lead alerted of the miss");
      const c = (await call(`/cases/${id}`, { token: lead })).json;
      assert.equal(c.owner?.name, "Lee Lead");
      assert.ok(c.activities.some((a) => a.type === "SLA_ALERT"));
      assert.match(c.activities.find((a) => a.type === "ASSIGNMENT" && a.data.to).data.reason, /search widened/);

      // Each alert fires once: another sweep adds nothing for this case.
      await call("/admin/sla/sweep", { token: admin, body: {} });
      const again = (await call("/notifications", { token: lead })).json.items.filter((n) => n.caseId === id);
      assert.equal(again.length, notes.length);
    } finally {
      await db.end();
    }
  }],
  ["notifications can be marked read", async () => {
    const priya = await token("priya@example.com");
    assert.ok((await call("/notifications", { token: priya })).json.unread > 0);
    const r = await call("/notifications/read", { token: priya, body: {} });
    assert.equal(r.json.unread, 0);
  }],
  ["another organization can't change this team or see its alerts", async () => {
    const nw = await token("admin@northwind.example");
    assert.equal((await call(`/team/agents/${await agentId("Priya Shah")}/status`, { token: nw, method: "PATCH", body: { status: "OFFLINE" } })).status, 404);
    assert.equal((await call(`/admin/agents/${await agentId("Priya Shah")}`, { token: nw, method: "PATCH", body: { maxConcurrentCases: 1 } })).status, 404);
    const board = (await call("/team", { token: nw })).json;
    assert.ok(board.agents.every((a) => a.name === "Nia Northwind"));
    const notes = (await call("/notifications", { token: nw })).json.items;
    assert.ok(notes.every((n) => !route.waitingCase || n.caseId !== route.waitingCase));
  }],
  // ---------- AI assistant ----------

  ["only admins can switch the AI assistant", async () => {
    assert.equal((await call("/admin/ai", { token: await token("lead@example.com"), method: "PUT", body: { enabled: true } })).status, 403);
  }],
  ["with the assistant on, it answers first and sets the case's category and severity", async () => {
    if (!(await scriptedAi())) return skip("API not running with AI_PROVIDER=scripted");
    await resetTeam();
    await setAi(true);
    const r = await startChat("Our office internet is completely down");
    const conv = await waitFor2(() => visitorConv(r.visitorToken), (c) => c.messages.some((m) => m.senderType === "AI"));
    assert.equal(conv.status, "BOT");
    const c = (await call(`/cases/${r.caseId}`, { token: await token("lead@example.com") })).json;
    assert.equal(c.category?.name, "Wi-Fi or connection drops");
    assert.equal(c.severity, "P1");
    assert.equal(c.owner, null, "not routed while the assistant has it");
    assert.ok(c.activities.some((a) => a.type === "AI_ACTION" && /category Wi-Fi/.test(a.body)));
    ai.chat = r;
  }],
  ["a follow-up the assistant can't solve goes to a person, with a summary, and is routed", async () => {
    if (!ai.chat) return skip("needs the previous test");
    await setStatus("Priya Shah", "ONLINE");
    await call("/widget/conversation/messages", { token: ai.chat.visitorToken, body: { body: "I restarted the router, still down" } });
    const conv = await waitFor2(() => visitorConv(ai.chat.visitorToken), (c) => c.status === "WAITING");
    assert.ok(conv.messages.some((m) => m.senderType === "SYSTEM" && /member of our team/.test(m.body)));
    const c = (await call(`/cases/${ai.chat.caseId}`, { token: await token("lead@example.com") })).json;
    const summary = c.activities.find((a) => a.type === "AI_SUMMARY");
    assert.match(summary.body, /^Issue: .+\nTried: .+\nMood: .+/);
    assert.equal(c.owner?.name, "Priya Shah", "P1 Networking → Priya (level 4)");
    await setStatus("Priya Shah", "OFFLINE");
  }],
  ["the first-response target starts when a person is needed, not while the assistant is helping", async () => {
    if (!(await scriptedAi())) return skip("API not running with AI_PROVIDER=scripted");
    await resetTeam();
    const lead = await token("lead@example.com");
    const theCase = async (r) => (await call(`/cases/${r.caseId}`, { token: lead })).json;
    const r = await startChat("My router is completely down");
    await waitFor2(() => visitorConv(r.visitorToken), (c) => c.messages.some((m) => m.senderType === "AI"));
    const helping = await theCase(r);
    assert.equal(helping.severity, "P1");
    assert.equal(helping.firstResponseDueAt, null, "nobody is late while the assistant is helping");
    assert.ok(helping.dueAt, "the resolution target still runs");

    const before = Date.now();
    await call("/widget/conversation/messages", { token: r.visitorToken, body: { body: "I want a real person" } });
    await waitFor2(() => visitorConv(r.visitorToken), (c) => c.status === "WAITING");
    const minutes = (new Date((await theCase(r)).firstResponseDueAt) - before) / 60_000;
    assert.ok(minutes > 14.9 && minutes < 15.3, `P1 gets 15 minutes from the handoff, got ${minutes}`);
  }],
  ["someone coming online doesn't get a chat the assistant is still handling", async () => {
    if (!(await scriptedAi())) return skip("API not running with AI_PROVIDER=scripted");
    await resetTeam();
    const lead = await token("lead@example.com");
    const owner = async (r) => (await call(`/cases/${r.caseId}`, { token: lead })).json.owner?.name;
    const r = await startChat("My router keeps dropping the connection");
    await waitFor2(() => visitorConv(r.visitorToken), (c) => c.messages.some((m) => m.senderType === "AI"));
    await setStatus("Priya Shah", "ONLINE");
    assert.equal(await owner(r), undefined, "nobody owns it while the assistant is helping");
    await call("/widget/conversation/messages", { token: r.visitorToken, body: { body: "I want a real person" } });
    await waitFor2(() => owner(r), (name) => name === "Priya Shah");
    await setStatus("Priya Shah", "OFFLINE");
  }],
  ["taking over from the assistant starts the target too", async () => {
    if (!(await scriptedAi())) return skip("API not running with AI_PROVIDER=scripted");
    const lead = await token("lead@example.com");
    const r = await startChat("My printer jams");
    await waitFor2(() => visitorConv(r.visitorToken), (c) => c.messages.some((m) => m.senderType === "AI"));
    await call(`/conversations/${r.conversationId}/join`, { token: lead, body: {} });
    assert.ok((await call(`/cases/${r.caseId}`, { token: lead })).json.firstResponseDueAt);
    await call(`/conversations/${r.conversationId}/end`, { token: lead, body: {} });
  }],
  ["a very long chat still shows its newest messages", async () => {
    if (!DATABASE_URL) return skip("set DATABASE_URL to add 510 messages at once");
    const { default: pg } = await import("pg");
    const db = new pg.Client({ connectionString: DATABASE_URL });
    await db.connect();
    try {
      const r = await startChat("Billing question");
      await db.query(
        `INSERT INTO messages (id, organization_id, conversation_id, sender_type, body, created_at)
         SELECT gen_random_uuid(), organization_id, id, 'CUSTOMER', 'line ' || n, started_at + n * interval '1 second'
         FROM conversations, generate_series(1, 510) n WHERE id = $1`,
        [r.conversationId],
      );
      const { messages } = await visitorConv(r.visitorToken);
      assert.equal(messages.length, 500);
      assert.equal(messages.at(-1).body, "line 510");
    } finally {
      await db.end();
    }
  }],
  ["asking for a person hands off at once, without the model", async () => {
    if (!(await scriptedAi())) return skip("API not running with AI_PROVIDER=scripted");
    const r = await startChat("Can I talk to a human please?");
    const conv = await waitFor2(() => visitorConv(r.visitorToken), (c) => c.status === "WAITING");
    assert.ok(!conv.messages.some((m) => m.senderType === "AI"));
    const c = (await call(`/cases/${r.caseId}`, { token: await token("lead@example.com") })).json;
    assert.equal(c.activities.find((a) => a.type === "AI_SUMMARY")?.data.reason, "customer_request");
  }],
  ["the assistant resolves the case when the customer confirms the fix", async () => {
    if (!(await scriptedAi())) return skip("API not running with AI_PROVIDER=scripted");
    const r = await startChat("The app keeps crashing when I open settings");
    await waitFor2(() => visitorConv(r.visitorToken), (c) => c.messages.some((m) => m.senderType === "AI"));
    await call("/widget/conversation/messages", { token: r.visitorToken, body: { body: "That fixed it, thanks!" } });
    const conv = await waitFor2(() => visitorConv(r.visitorToken), (c) => c.status === "ENDED");
    assert.ok(conv.messages.some((m) => m.senderType === "AI" && /closed your case/.test(m.body)));
    const c = (await call(`/cases/${r.caseId}`, { token: await token("lead@example.com") })).json;
    assert.equal(c.status, "RESOLVED");
    assert.equal(c.category?.name, "App crash or bug");
  }],
  ["if the assistant declines, the chat goes to a person", async () => {
    if (!(await scriptedAi())) return skip("API not running with AI_PROVIDER=scripted");
    const r = await startChat("refuse-test");
    await waitFor2(() => visitorConv(r.visitorToken), (c) => c.status === "WAITING");
    const c = (await call(`/cases/${r.caseId}`, { token: await token("lead@example.com") })).json;
    assert.equal(c.activities.find((a) => a.type === "AI_SUMMARY")?.data.reason, "sensitive_topic");
  }],
  ["an agent can take over from the assistant, which then stays quiet", async () => {
    if (!(await scriptedAi())) return skip("API not running with AI_PROVIDER=scripted");
    const r = await startChat("My laptop screen flickers");
    await waitFor2(() => visitorConv(r.visitorToken), (c) => c.messages.some((m) => m.senderType === "AI"));
    const join = await call(`/conversations/${r.conversationId}/join`, { token: await token("lead@example.com"), body: {} });
    assert.equal(join.status, 200);
    const before = (await visitorConv(r.visitorToken)).messages.filter((m) => m.senderType === "AI").length;
    await call("/widget/conversation/messages", { token: r.visitorToken, body: { body: "Hello?" } });
    await new Promise((res) => setTimeout(res, 1500));
    const after = await visitorConv(r.visitorToken);
    assert.equal(after.status, "LIVE");
    assert.equal(after.messages.filter((m) => m.senderType === "AI").length, before);
    await call(`/conversations/${r.conversationId}/end`, { token: await token("lead@example.com"), body: {} });
  }],
  ["with the assistant off, chats go straight to people", async () => {
    await setAi(false);
    const r = await startChat("Billing question about my plan");
    assert.equal((await visitorConv(r.visitorToken)).status, "WAITING");
  }],
  ["cleanup: AI assistant back on (the seeded default)", async () => {
    await setAi(true);
    await resetTeam(8);
  }],
];

const tokens = new Map();
async function token(email) {
  if (!tokens.has(email)) {
    const r = await call("/auth/login", { body: { email, password: PASSWORD } });
    assert.equal(r.status, 200, `login ${email}`);
    tokens.set(email, r.json.accessToken);
  }
  return tokens.get(email);
}
async function findContact(t, email) {
  const r = await call(`/contacts?q=${encodeURIComponent(email)}`, { token: t });
  const c = r.json.items.find((x) => x.email === email);
  assert.ok(c, `contact ${email} exists`);
  return c;
}
const state = {};

const ai = {};
async function setAi(enabled) {
  const r = await call("/admin/ai", { token: await token("admin@example.com"), method: "PUT", body: { enabled } });
  assert.equal(r.status, 200, `set AI ${enabled}`);
  return r.json;
}
async function scriptedAi() {
  const s = (await call("/admin/routing", { token: await token("admin@example.com") })).json;
  return s.ai?.configured && s.ai.provider === "scripted";
}
async function startChat(message) {
  const r = await call("/widget/demo/conversations", { body: { name: "Ari Assistant", email: `ai-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@example.com`, message } });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  return r.json;
}
async function visitorConv(t) {
  return (await call("/widget/conversation", { token: t })).json;
}
/** Poll until the predicate holds (the AI answers in the background). */
async function waitFor2(get, predicate, ms = 8000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    last = await get();
    if (predicate(last)) return last;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timed out; last state: ${JSON.stringify(last).slice(0, 300)}`);
}

const route = {};
let lookupsCache;
async function lookups() {
  lookupsCache ??= (await call("/lookups", { token: await token("lead@example.com") })).json;
  return lookupsCache;
}
async function agentId(name) {
  const a = (await lookups()).agents.find((x) => x.name === name);
  assert.ok(a, `agent ${name}`);
  return a.id;
}
async function categoryId(name) {
  const c = (await lookups()).categories.find((x) => x.name === name);
  assert.ok(c, `category ${name}`);
  return c.id;
}
async function setStatus(name, status) {
  const r = await call(`/team/agents/${await agentId(name)}/status`, { token: await token("lead@example.com"), method: "PATCH", body: { status } });
  assert.equal(r.status, 200, `set ${name} ${status}`);
}
/**
 * Everyone in the demo org offline. During the run agents get room for 100 cases, so open cases
 * left over from earlier runs don't fill them; cleanup restores the seeded 8.
 */
async function resetTeam(capacity = 100) {
  const admin = await token("admin@example.com");
  for (const a of (await lookups()).agents) {
    await setStatus(a.name, "OFFLINE");
    await call(`/admin/agents/${a.id}`, { token: admin, method: "PATCH", body: { maxConcurrentCases: capacity } });
  }
}
async function newContact(t) {
  const r = await call("/contacts", { token: t, body: { firstName: "Route", lastName: "Test", email: `route-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com` } });
  assert.equal(r.status, 201);
  return r.json.id;
}

const chat = {};
let skipped = 0;
function skip(why) {
  skipped++;
  return `skipped: ${why}`;
}

function connect(ns, authToken, origin) {
  return new Promise((resolve, reject) => {
    const s = io(API + ns, {
      auth: { token: authToken },
      transports: ["websocket"],
      reconnection: false,
      extraHeaders: origin ? { origin } : undefined,
    });
    const timer = setTimeout(() => (s.close(), reject(new Error("connect timeout"))), 5000);
    s.on("connect", () => (clearTimeout(timer), resolve(s)));
    s.on("connect_error", (err) => (clearTimeout(timer), s.close(), reject(err)));
  });
}
function ack(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.timeout(5000).emit(event, payload, (err, res) => {
      if (err) return reject(new Error(`${event}: no answer`));
      res?.ok ? resolve(res.data) : reject(new Error(res?.error ?? `${event} failed`));
    });
  });
}
function waitFor(socket, event, predicate = () => true, ms = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => (socket.off(event, handler), reject(new Error(`timed out waiting for ${event}`))), ms);
    function handler(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}
async function mailLink(to) {
  for (let i = 0; i < 20; i++) {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    const id = list.messages?.[0]?.ID;
    if (id) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json();
      const link = msg.Text.match(/https?:\/\/\S+crm_login=\S+/)?.[0];
      if (link) return link;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no sign-in email for ${to} in Mailpit`);
}

let failed = 0;
for (const [name, fn] of tests) {
  try {
    const result = await fn();
    if (typeof result === "string" && result.startsWith("skipped")) console.log(`  skip  ${name} (${result.slice(9)})`);
    else console.log(`  ok    ${name}`);
  } catch (err) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${err.message.split("\n").filter(Boolean).slice(0, 4).join("\n        ")}`);
  }
}
const passed = tests.length - failed - skipped;
console.log(failed ? `\n${failed} of ${tests.length} failed` : `\n${passed} passed${skipped ? `, ${skipped} skipped` : ""}`);
process.exit(failed ? 1 : 0);
