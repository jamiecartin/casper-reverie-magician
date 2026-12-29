export interface ChatMessage {
  id: string;
  conversationId: string;
  senderType: "CUSTOMER" | "AI" | "AGENT" | "SYSTEM";
  body: string;
  createdAt: string;
  agentName: string | null;
}

export type ConversationStatus = "BOT" | "WAITING" | "LIVE" | "ENDED";

export interface Conversation {
  id: string;
  status: ConversationStatus;
  caseNumber: string | null;
  messages: ChatMessage[];
}

export interface Started {
  conversationId: string;
  caseNumber: string;
  visitorToken: string;
}

export interface Profile {
  firstName: string;
  lastName: string;
  email: string;
  devices: { id: string; type: string; make: string | null; model: string | null; osName: string | null; osVersion: string | null; browser: string | null }[];
  cases: {
    id: string;
    caseNumber: string;
    subject: string;
    status: string;
    createdAt: string;
    updatedAt: string;
    conversation: { id: string; status: ConversationStatus } | null;
  }[];
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Calls the API's public /widget endpoints. */
export function client(base: string) {
  async function call<T>(path: string, init: { method?: string; body?: unknown; token?: string | null } = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${base}/widget${path}`, {
        method: init.method ?? (init.body ? "POST" : "GET"),
        headers: {
          "content-type": "application/json",
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
      });
    } catch {
      throw new ApiError(0, "Can't reach support right now. Check your connection and try again.");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const m = (data as { message?: string | string[] }).message;
      throw new ApiError(res.status, (Array.isArray(m) ? m[0] : m) ?? "Something went wrong. Please try again.");
    }
    return data as T;
  }
  return { call };
}

/** localStorage that never throws (private windows, blocked storage). */
export const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      /* storage unavailable: the chat still works until the page is closed */
    }
  },
};
