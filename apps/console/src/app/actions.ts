"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api, ApiError, SESSION_COOKIE, type AgentProfile } from "@/lib/api";

export interface LoginState {
  error?: string;
  email?: string;
}

export async function login(_prev: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email and password.", email };

  let token: string;
  try {
    const res = await api<{ accessToken: string; agent: AgentProfile }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    token = res.accessToken;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 400)) {
      return { error: "That email and password don't match.", email };
    }
    if (err instanceof ApiError && err.status === 429) {
      return { error: "Too many attempts. Wait a few minutes and try again.", email };
    }
    return { error: "Can't reach the server right now. Try again shortly.", email };
  }

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    path: "/",
    maxAge: 8 * 60 * 60, // matches the API token lifetime
  });
  // Signing in to the console makes the agent available for routed cases.
  await api("/me/status", {
    method: "PATCH",
    body: JSON.stringify({ status: "ONLINE" }),
    headers: { authorization: `Bearer ${token}` },
  }).catch(() => undefined);
  redirect("/");
}

export async function logout() {
  // Signing out stops new cases being routed to this agent.
  await api("/me/status", { method: "PATCH", body: JSON.stringify({ status: "OFFLINE" }) }).catch(() => undefined);
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
