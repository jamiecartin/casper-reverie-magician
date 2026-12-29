import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

export const SESSION_COOKIE = "crm_session";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Server-side call to the API. Adds the signed-in agent's token when there is one. */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string | string[] } & Record<string, unknown>;
    const message = Array.isArray(body.message) ? body.message.join(", ") : body.message;
    throw new ApiError(res.status, message ?? res.statusText, body);
  }
  return (await res.json()) as T;
}

/** Like `api`, for pages: an expired session goes to sign-in, a missing record to the 404 page. */
export async function load<T>(path: string): Promise<T> {
  try {
    return await api<T>(path);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) redirect("/login");
    if (err instanceof ApiError && (err.status === 404 || err.status === 400)) notFound();
    throw err;
  }
}

// ---------- Types returned by the API ----------

export type Role = "AGENT" | "LEAD" | "ADMIN";
export type Severity = "P1" | "P2" | "P3" | "P4";
export type CaseStatus = "NEW" | "ASSIGNED" | "IN_PROGRESS" | "WAITING_ON_CUSTOMER" | "RESOLVED" | "CLOSED" | "REOPENED";
export type DeviceType = "PHONE" | "TABLET" | "LAPTOP" | "DESKTOP" | "ROUTER" | "SMART_HOME" | "OTHER";

export interface AgentProfile {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: "ONLINE" | "AWAY" | "OFFLINE";
  maxConcurrentCases: number;
  organization: { id: string; name: string; slug: string };
  openCases: number;
  skills: { name: string; level: number }[];
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Device {
  id: string;
  source: "CUSTOMER" | "BROWSER" | "AGENT" | "INTEGRATION";
  type: DeviceType;
  make: string | null;
  model: string | null;
  osName: string | null;
  osVersion: string | null;
  browser: string | null;
  serialNumber: string | null;
  imei: string | null;
  appVersion: string | null;
  firstSeen: string;
  lastSeen: string;
}

export interface ContactListItem {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  phones: string[];
  tags: string[];
  account: { name: string } | null;
  openCases: number;
}

export interface Activity {
  id: string;
  type: "NOTE" | "STATUS_CHANGE" | "ASSIGNMENT" | "MESSAGE" | "AI_SUMMARY" | "SEVERITY_CHANGE" | "SLA_ALERT" | "AI_ACTION";
  body: string | null;
  data: Record<string, string | null>;
  isInternal: boolean;
  createdAt: string;
  actor: { id?: string; name: string } | null;
}

export interface Contact360 {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  emails: string[];
  phones: string[];
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  preferredChannel: string | null;
  timezone: string | null;
  tags: string[];
  createdAt: string;
  account: { id: string; name: string; type: string; tier: string | null } | null;
  devices: Device[];
  cases: {
    id: string;
    caseNumber: string;
    subject: string;
    status: CaseStatus;
    severity: Severity;
    createdAt: string;
    resolvedAt: string | null;
    dueAt: string | null;
    owner: { id: string; name: string } | null;
    category: { name: string } | null;
    device: { id: string; make: string | null; model: string | null } | null;
  }[];
  conversations: {
    id: string;
    status: string;
    channel: string;
    startedAt: string;
    endedAt: string | null;
    case: { id: string; caseNumber: string } | null;
    _count: { messages: number };
  }[];
  activity: (Activity & { case: { id: string; caseNumber: string } })[];
  stats: { openCases: number; totalCases: number; lastContactAt: string | null };
}

export interface CaseListItem {
  id: string;
  caseNumber: string;
  subject: string;
  status: CaseStatus;
  severity: Severity;
  createdAt: string;
  updatedAt: string;
  firstResponseDueAt: string | null;
  firstRespondedAt: string | null;
  dueAt: string | null;
  contact: { id: string; firstName: string; lastName: string; email: string };
  owner: { id: string; name: string } | null;
  queue: { id: string; name: string } | null;
  category: { id: string; name: string } | null;
}

export interface CaseDetail {
  id: string;
  caseNumber: string;
  subject: string;
  description: string | null;
  status: CaseStatus;
  severity: Severity;
  source: string;
  createdAt: string;
  updatedAt: string;
  firstResponseDueAt: string | null;
  firstRespondedAt: string | null;
  dueAt: string | null;
  resolvedAt: string | null;
  allowedStatuses: CaseStatus[];
  contact: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phones: string[];
    tags: string[];
    timezone: string | null;
    account: { name: string; tier: string | null } | null;
    devices: Pick<Device, "id" | "type" | "make" | "model" | "serialNumber" | "browser">[];
    _count: { cases: number };
  };
  device: Device | null;
  owner: { id: string; name: string; email: string } | null;
  queue: { id: string; name: string } | null;
  category: { id: string; name: string; skill: { name: string } } | null;
  conversation: {
    id: string;
    status: "BOT" | "WAITING" | "LIVE" | "ENDED";
    verified: boolean;
    messages: { id: string; senderType: "CUSTOMER" | "AI" | "AGENT" | "SYSTEM"; body: string; createdAt: string; agent: { name: string } | null }[];
  } | null;
  activities: Activity[];
}

export interface Lookups {
  agents: { id: string; name: string; role: Role; status: string }[];
  categories: { id: string; name: string; skill: { name: string } }[];
  queues: { id: string; name: string }[];
}

export interface SearchResults {
  q: string;
  contacts: { id: string; firstName: string; lastName: string; email: string; phones: string[] }[];
  cases: { id: string; caseNumber: string; subject: string; status: CaseStatus; severity: Severity; contact: { firstName: string; lastName: string } }[];
  devices: {
    id: string;
    type: DeviceType;
    make: string | null;
    model: string | null;
    serialNumber: string | null;
    imei: string | null;
    contact: { id: string; firstName: string; lastName: string };
  }[];
}

export interface InboxItem {
  id: string;
  status: "BOT" | "WAITING" | "LIVE" | "ENDED";
  verified: boolean;
  startedAt: string;
  lastMessageAt: string;
  contact: { id: string; firstName: string; lastName: string; email: string };
  case: { id: string; caseNumber: string; subject: string; severity: Severity; owner: { id: string; name: string } | null } | null;
  lastMessage: { body: string; senderType: string; createdAt: string } | null;
}

export interface Inbox {
  waiting: InboxItem[];
  withAi: InboxItem[];
  live: InboxItem[];
  counts: { waiting: number; withAi: number; live: number };
}

/** A chat message as the live-chat socket sends it. */
export interface ChatMessage {
  id: string;
  conversationId: string;
  senderType: "CUSTOMER" | "AI" | "AGENT" | "SYSTEM";
  body: string;
  createdAt: string;
  agentName: string | null;
}

export type AgentStatus = "ONLINE" | "AWAY" | "OFFLINE";

export interface AppNotification {
  id: string;
  type: "CASE_ASSIGNED" | "SLA_WARNING" | "SLA_BREACHED";
  caseId: string | null;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
  case?: { id: string; caseNumber: string; subject: string } | null;
}

export interface TeamBoard {
  agents: {
    id: string;
    name: string;
    role: Role;
    status: AgentStatus;
    statusChangedAt: string | null;
    maxConcurrentCases: number;
    lastAssignedAt: string | null;
    openCases: number;
    skills: { id: string; name: string; level: number }[];
  }[];
  queues: { id: string | null; name: string; skill: string | null; waiting: number; oldest: string | null }[];
  atRisk: {
    id: string;
    caseNumber: string;
    subject: string;
    severity: Severity;
    status: CaseStatus;
    firstResponseDueAt: string | null;
    firstRespondedAt: string | null;
    dueAt: string | null;
    owner: { id: string; name: string } | null;
    queue: { name: string } | null;
  }[];
}

export interface RoutingSettings {
  agents: { id: string; name: string; role: Role; maxConcurrentCases: number; skills: { skillId: string; level: number }[] }[];
  skills: { id: string; name: string }[];
  sla: { severity: Severity; firstResponseMinutes: number; resolutionMinutes: number }[];
  ai: { configured: boolean; provider: "anthropic" | "scripted" | "off"; model: string | null; enabled: boolean };
}
