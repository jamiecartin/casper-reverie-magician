/**
 * Demo data for two organizations: agents with skills, queues, SLA policies, and a few customers with devices and cases.
 * Every seeded agent signs in with SEED_DEMO_PASSWORD (see .env.example). Demo use only.
 *
 * Skips if agents already exist, so it is safe to run on every container start.
 * Use `npm run db:reset` to wipe and reseed.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import { PrismaClient, type Role, type Severity } from "../src/generated/prisma/client.js";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const SKILLS = ["Billing", "Hardware", "Networking", "Software", "Accounts"] as const;
type SkillName = (typeof SKILLS)[number];

const CATEGORIES: Record<string, SkillName> = {
  "Billing question": "Billing",
  "Refund request": "Billing",
  "Device not working": "Hardware",
  "Wi-Fi or connection drops": "Networking",
  "App crash or bug": "Software",
  "Login or password problem": "Accounts",
};

const AGENTS: { name: string; email: string; role: Role; skills: Partial<Record<SkillName, number>> }[] = [
  { name: "Avery Admin", email: "admin@example.com", role: "ADMIN", skills: {} },
  { name: "Lee Lead", email: "lead@example.com", role: "LEAD", skills: { Networking: 5, Hardware: 4, Billing: 3 } },
  { name: "Sam Rivera", email: "sam@example.com", role: "AGENT", skills: { Billing: 5, Accounts: 3 } },
  { name: "Priya Shah", email: "priya@example.com", role: "AGENT", skills: { Networking: 4, Hardware: 3 } },
  { name: "Jordan Kim", email: "jordan@example.com", role: "AGENT", skills: { Software: 5, Accounts: 4 } },
  { name: "Casey Nguyen", email: "casey@example.com", role: "AGENT", skills: { Hardware: 2, Software: 2, Billing: 1 } },
];

// Minutes. Business-day targets use 8 working hours per day until business-hours calendars land.
const SLA: { severity: Severity; firstResponseMinutes: number; resolutionMinutes: number }[] = [
  { severity: "P1", firstResponseMinutes: 15, resolutionMinutes: 4 * 60 },
  { severity: "P2", firstResponseMinutes: 60, resolutionMinutes: 1 * 8 * 60 },
  { severity: "P3", firstResponseMinutes: 4 * 60, resolutionMinutes: 3 * 8 * 60 },
  { severity: "P4", firstResponseMinutes: 8 * 60, resolutionMinutes: 5 * 8 * 60 },
];

async function main() {
  if ((await prisma.agent.count()) > 0) {
    console.log("Seed skipped: agents already exist. Run `npm run db:reset` to reseed.");
    return;
  }

  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password) throw new Error("SEED_DEMO_PASSWORD must be set to seed demo agents");
  const passwordHash = await argon2.hash(password);

  const org = await prisma.organization.create({ data: { name: "Demo Support Co", slug: "demo" } });

  await prisma.slaPolicy.createMany({ data: SLA.map((p) => ({ ...p, organizationId: org.id })) });

  const skills = new Map<SkillName, string>();
  for (const name of SKILLS) {
    const skill = await prisma.skill.create({ data: { organizationId: org.id, name } });
    skills.set(name, skill.id);
    await prisma.queue.create({ data: { organizationId: org.id, name: `${name} queue`, skillId: skill.id } });
  }
  const enterpriseQueue = await prisma.queue.create({ data: { organizationId: org.id, name: "Enterprise queue" } });
  await prisma.routingRule.create({
    data: {
      organizationId: org.id,
      name: "Enterprise accounts go to the Enterprise queue",
      priority: 10,
      conditions: { accountTier: "Enterprise" },
      action: "QUEUE",
      queueId: enterpriseQueue.id,
    },
  });

  const categories = new Map<string, string>();
  for (const [name, skill] of Object.entries(CATEGORIES)) {
    const c = await prisma.category.create({ data: { organizationId: org.id, name, skillId: skills.get(skill)! } });
    categories.set(name, c.id);
  }

  const agents = new Map<string, string>();
  for (const a of AGENTS) {
    const agent = await prisma.agent.create({
      data: {
        organizationId: org.id,
        name: a.name,
        email: a.email,
        role: a.role,
        passwordHash,
        skills: {
          create: Object.entries(a.skills).map(([skill, level]) => ({
            skillId: skills.get(skill as SkillName)!,
            level,
          })),
        },
      },
    });
    agents.set(a.email, agent.id);
  }

  const acme = await prisma.account.create({ data: { organizationId: org.id, name: "Acme Dental", type: "BUSINESS", tier: "Enterprise" } });

  const maria = await prisma.contact.create({
    data: {
      organizationId: org.id,
      firstName: "Maria",
      lastName: "Lopez",
      email: "maria.lopez@example.net",
      emails: ["maria.l@example.com"],
      phones: ["+1 555 0101"],
      city: "Austin",
      region: "TX",
      country: "US",
      timezone: "America/Chicago",
      preferredChannel: "chat",
      tags: ["vip"],
      devices: {
        create: [
          { organizationId: org.id, source: "CUSTOMER", type: "ROUTER", make: "Netlink", model: "AX3000", osName: "Firmware", osVersion: "2.4.1", serialNumber: "NL-AX3-000981" },
          { organizationId: org.id, source: "BROWSER", type: "PHONE", browser: "Chrome 142", make: "Pixel", model: "9", osName: "Android", osVersion: "16", appVersion: "3.2.0" },
        ],
      },
    },
    include: { devices: true },
  });

  const dev = await prisma.contact.create({
    data: {
      organizationId: org.id,
      firstName: "Devon",
      lastName: "Brooks",
      email: "devon@acme-dental.example",
      emails: [],
      phones: ["+1 555 0144"],
      city: "Denver",
      region: "CO",
      country: "US",
      timezone: "America/Denver",
      accountId: acme.id,
      devices: {
        create: [{ organizationId: org.id, source: "AGENT", type: "LAPTOP", make: "ThinkBook", model: "14 G7", osName: "Windows", osVersion: "11 24H2", serialNumber: "TB14-77310" }],
      },
    },
    include: { devices: true },
  });

  await prisma.contact.create({
    data: { organizationId: org.id, firstName: "Alex", lastName: "Chen", email: "alex.chen@example.org", emails: [], phones: [], tags: [] },
  });

  const now = Date.now();
  const opened = new Date(now);
  const due = (sev: Severity, kind: "first" | "resolve") => {
    const p = SLA.find((s) => s.severity === sev)!;
    return new Date(now + (kind === "first" ? p.firstResponseMinutes : p.resolutionMinutes) * 60_000);
  };

  // Open case with a chat transcript, assigned to Priya (Networking 4).
  const wifiCase = await prisma.case.create({
    data: {
      organizationId: org.id,
      subject: "Wi-Fi drops every evening",
      description: "Router disconnects around 7pm daily for 5-10 minutes.",
      status: "IN_PROGRESS",
      severity: "P3",
      source: "AI",
      categoryId: categories.get("Wi-Fi or connection drops"),
      contactId: maria.id,
      deviceId: maria.devices.find((d) => d.type === "ROUTER")!.id,
      ownerId: agents.get("priya@example.com"),
      responseClockFrom: opened,
      firstResponseDueAt: due("P3", "first"),
      dueAt: due("P3", "resolve"),
      activities: {
        create: [
          { organizationId: org.id, type: "AI_SUMMARY", body: "Issue: nightly Wi-Fi drops. Tried: router restart. Mood: frustrated but patient." },
          { organizationId: org.id, type: "ASSIGNMENT", data: { to: "Priya Shah", reason: "Networking skill 4, lowest load" } },
          { organizationId: org.id, type: "NOTE", body: "Firmware is two versions behind; will walk customer through update.", actorId: agents.get("priya@example.com") },
        ],
      },
      conversation: {
        create: {
          organizationId: org.id,
          status: "LIVE",
          contactId: maria.id,
          userAgent: "Mozilla/5.0 (Android 16; Mobile)",
          messages: {
            create: [
              { organizationId: org.id, senderType: "CUSTOMER", body: "My Wi-Fi keeps dropping every night around 7." },
              { organizationId: org.id, senderType: "AI", body: "Sorry about that. I've opened a case for you. Have you tried restarting the router?" },
              { organizationId: org.id, senderType: "CUSTOMER", body: "Yes, twice. Still happens." },
              { organizationId: org.id, senderType: "SYSTEM", body: "Handed off to a human agent." },
              { organizationId: org.id, senderType: "AGENT", agentId: agents.get("priya@example.com"), body: "Hi Maria, I'm Priya. Let's check your router firmware." },
            ],
          },
        },
      },
    },
  });

  // Resolved past case for history on Maria's profile.
  await prisma.case.create({
    data: {
      organizationId: org.id,
      subject: "Charged twice for October",
      status: "CLOSED",
      severity: "P2",
      source: "CHAT",
      categoryId: categories.get("Billing question"),
      contactId: maria.id,
      ownerId: agents.get("sam@example.com"),
      resolvedAt: new Date(now - 40 * 24 * 3600_000),
      activities: { create: [{ organizationId: org.id, type: "NOTE", body: "Duplicate charge refunded.", actorId: agents.get("sam@example.com") }] },
    },
  });

  // Unassigned P1 from an Enterprise account, waiting in the Enterprise queue.
  await prisma.case.create({
    data: {
      organizationId: org.id,
      subject: "Office laptops can't reach the practice software",
      status: "NEW",
      severity: "P1",
      source: "MANUAL",
      categoryId: categories.get("Device not working"),
      contactId: dev.id,
      deviceId: dev.devices[0]!.id,
      queueId: enterpriseQueue.id,
      responseClockFrom: opened,
      firstResponseDueAt: due("P1", "first"),
      dueAt: due("P1", "resolve"),
    },
  });

  // A second, tiny tenant so the tests can check that organizations never see each other's data.
  const other = await prisma.organization.create({ data: { name: "Northwind Help Desk", slug: "northwind" } });
  await prisma.agent.create({
    data: { organizationId: other.id, name: "Nia Northwind", email: "admin@northwind.example", role: "ADMIN", passwordHash },
  });
  await prisma.contact.create({
    data: { organizationId: other.id, firstName: "Omar", lastName: "Haddad", email: "omar@example.com", emails: [], phones: [], tags: [] },
  });

  const counts = {
    organizations: await prisma.organization.count(),
    agents: await prisma.agent.count(),
    contacts: await prisma.contact.count(),
    cases: await prisma.case.count(),
  };
  console.log(`Seeded demo data: ${JSON.stringify(counts)}. First case number: ${wifiCase.caseNumber}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
