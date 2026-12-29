"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/action-form";
import { api, ApiError } from "@/lib/api";

const text = (form: FormData, key: string) => String(form.get(key) ?? "").trim();
const optional = (form: FormData, key: string) => text(form, key) || undefined;
/** Empty select value means "clear it" (e.g. unassign). */
const nullable = (form: FormData, key: string) => text(form, key) || null;
const list = (form: FormData, key: string) =>
  text(form, key)
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Turn an API failure into a message for the form. A lost session goes to sign-in. */
function failure(err: unknown): FormState {
  if (err instanceof ApiError) {
    if (err.status === 401) redirect("/login");
    if (err.status === 403) return { error: err.message || "You don't have permission to do that." };
    if (err.status < 500) return { error: err.message };
  }
  return { error: "Something went wrong. Try again." };
}

/** On update, a blanked-out optional field is sent as null so it's cleared, not left unchanged. */
function contactFields(form: FormData, update = false) {
  const optional = (f: FormData, key: string) => text(f, key) || (update ? null : undefined);
  return {
    firstName: text(form, "firstName"),
    lastName: text(form, "lastName"),
    email: text(form, "email"),
    emails: list(form, "emails"),
    phones: list(form, "phones"),
    addressLine1: optional(form, "addressLine1"),
    addressLine2: optional(form, "addressLine2"),
    city: optional(form, "city"),
    region: optional(form, "region"),
    postalCode: optional(form, "postalCode"),
    country: optional(form, "country")?.toUpperCase(),
    timezone: optional(form, "timezone"),
    preferredChannel: optional(form, "preferredChannel"),
    tags: list(form, "tags"),
  };
}

export async function createContact(_prev: FormState, form: FormData): Promise<FormState> {
  let id: string;
  try {
    id = (await api<{ id: string }>("/contacts", { method: "POST", body: JSON.stringify(contactFields(form)) })).id;
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && typeof err.body.existingId === "string") {
      return { error: "A contact with this email already exists.", link: { href: `/contacts/${err.body.existingId}`, label: "Open their profile" } };
    }
    return failure(err);
  }
  redirect(form.get("then") === "case" ? `/cases/new?contactId=${id}` : `/contacts/${id}`);
}

export async function updateContact(_prev: FormState, form: FormData): Promise<FormState> {
  const id = text(form, "id");
  try {
    await api(`/contacts/${id}`, { method: "PATCH", body: JSON.stringify(contactFields(form, true)) });
  } catch (err) {
    if (err instanceof ApiError && err.status === 409 && typeof err.body.existingId === "string") {
      return { error: "Another contact already uses this email.", link: { href: `/contacts/${err.body.existingId}`, label: "Open their profile" } };
    }
    return failure(err);
  }
  redirect(`/contacts/${id}`);
}

export async function addDevice(_prev: FormState, form: FormData): Promise<FormState> {
  const contactId = text(form, "contactId");
  try {
    await api(`/contacts/${contactId}/devices`, {
      method: "POST",
      body: JSON.stringify({
        type: optional(form, "type"),
        make: optional(form, "make"),
        model: optional(form, "model"),
        osName: optional(form, "osName"),
        osVersion: optional(form, "osVersion"),
        serialNumber: optional(form, "serialNumber"),
        imei: optional(form, "imei"),
      }),
    });
  } catch (err) {
    return failure(err);
  }
  revalidatePath(`/contacts/${contactId}`);
  return { ok: String(Date.now()) };
}

export async function createCase(_prev: FormState, form: FormData): Promise<FormState> {
  let id: string;
  try {
    id = (
      await api<{ id: string }>("/cases", {
        method: "POST",
        body: JSON.stringify({
          contactId: text(form, "contactId"),
          subject: text(form, "subject"),
          description: optional(form, "description"),
          severity: optional(form, "severity"),
          categoryId: optional(form, "categoryId"),
          deviceId: optional(form, "deviceId"),
          ownerId: optional(form, "ownerId"),
          queueId: optional(form, "queueId"),
        }),
      })
    ).id;
  } catch (err) {
    return failure(err);
  }
  redirect(`/cases/${id}`);
}

export async function updateCase(_prev: FormState, form: FormData): Promise<FormState> {
  const id = text(form, "id");
  const body: Record<string, unknown> = {};
  // Only send the fields this form contains, so the details form and the quick actions can share it.
  for (const key of ["status", "severity"] as const) if (form.has(key)) body[key] = text(form, key);
  for (const key of ["categoryId", "ownerId", "queueId", "deviceId"] as const) if (form.has(key)) body[key] = nullable(form, key);
  try {
    await api(`/cases/${id}`, { method: "PATCH", body: JSON.stringify(body) });
  } catch (err) {
    return failure(err);
  }
  revalidatePath(`/cases/${id}`);
  return { ok: String(Date.now()) };
}

export async function addNote(_prev: FormState, form: FormData): Promise<FormState> {
  const id = text(form, "id");
  try {
    await api(`/cases/${id}/notes`, {
      method: "POST",
      body: JSON.stringify({ body: text(form, "body"), isInternal: form.get("visibility") !== "public" }),
    });
  } catch (err) {
    return failure(err);
  }
  revalidatePath(`/cases/${id}`);
  return { ok: String(Date.now()) };
}

// ---------- Live chat ----------

/**
 * A 2-minute ticket for the browser to open the live-chat socket. The 8-hour session token stays
 * in the HTTP-only cookie; only this short-lived ticket reaches browser JavaScript.
 */
export async function getSocketToken(): Promise<string> {
  return (await api<{ token: string }>("/auth/socket-token", { method: "POST" })).token;
}

/** Waiting and live chat counts, for the nav badge. */
export async function getInboxCounts(): Promise<{ waiting: number; live: number }> {
  try {
    return (await api<{ counts: { waiting: number; live: number } }>("/conversations")).counts;
  } catch {
    return { waiting: 0, live: 0 };
  }
}

// ---------- Presence, notifications, team, settings ----------

export async function setMyStatus(status: "ONLINE" | "AWAY" | "OFFLINE"): Promise<{ routed: number }> {
  const r = await api<{ routed: number }>("/me/status", { method: "PATCH", body: JSON.stringify({ status }) });
  revalidatePath("/", "layout");
  return r;
}

export async function getNotifications() {
  return api<{ items: import("@/lib/api").AppNotification[]; unread: number }>("/notifications");
}

export async function markNotificationsRead(ids?: string[]): Promise<{ unread: number }> {
  return api<{ unread: number }>("/notifications/read", { method: "POST", body: JSON.stringify(ids ? { ids } : {}) });
}

export async function setAgentStatus(_prev: FormState, form: FormData): Promise<FormState> {
  try {
    await api(`/team/agents/${text(form, "agentId")}/status`, { method: "PATCH", body: JSON.stringify({ status: text(form, "status") }) });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/team");
  return { ok: String(Date.now()) };
}

export async function updateAgentRouting(_prev: FormState, form: FormData): Promise<FormState> {
  const skills = [...form.entries()]
    .filter(([k]) => k.startsWith("skill:"))
    .map(([k, v]) => ({ skillId: k.slice(6), level: Number(v) }));
  try {
    await api(`/admin/agents/${text(form, "agentId")}`, {
      method: "PATCH",
      body: JSON.stringify({ maxConcurrentCases: Number(text(form, "maxConcurrentCases")), skills }),
    });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings");
  return { ok: String(Date.now()) };
}

export async function updateSla(_prev: FormState, form: FormData): Promise<FormState> {
  const policies = (["P1", "P2", "P3", "P4"] as const).map((severity) => ({
    severity,
    firstResponseMinutes: Number(text(form, `${severity}:first`)),
    resolutionMinutes: Number(text(form, `${severity}:resolve`)),
  }));
  try {
    await api("/admin/sla", { method: "PUT", body: JSON.stringify({ policies }) });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings");
  return { ok: "SLA targets saved. They apply to new cases and severity changes." };
}

// ---------- AI assistant ----------

export async function updateAiEnabled(_prev: FormState, form: FormData): Promise<FormState> {
  try {
    await api("/admin/ai", { method: "PUT", body: JSON.stringify({ enabled: form.get("enabled") === "true" }) });
  } catch (err) {
    return failure(err);
  }
  revalidatePath("/settings");
  return { ok: String(Date.now()) };
}
