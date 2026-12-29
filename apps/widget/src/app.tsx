import { useEffect, useRef, useState } from "preact/hooks";
import { io, type Socket } from "socket.io-client";
import { ApiError, client, store, type ChatMessage, type Conversation, type ConversationStatus, type Profile, type Started } from "./api";
import { captureDevice, describeDevice } from "./device";
import { merge } from "./messages";

type Screen = "start" | "signin" | "signin-sent" | "cases" | "add-device" | "chat";

const STATUS_LABEL: Record<string, string> = {
  NEW: "Received",
  ASSIGNED: "Assigned",
  IN_PROGRESS: "In progress",
  WAITING_ON_CUSTOMER: "Waiting on you",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
  REOPENED: "Reopened",
};

export interface WidgetProps {
  org: string;
  api: string;
  /** Show the panel right away instead of only the button. */
  startOpen?: boolean;
  /** Fills in the first form, for demos. */
  example?: { name: string; email: string; message: string };
}

export function App({ org, api, startOpen = false, example }: WidgetProps) {
  const http = client(api);
  const keys = { visitor: `crm:${org}:visitor`, customer: `crm:${org}:customer` };

  const [open, setOpen] = useState(startOpen);
  const [orgName, setOrgName] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>("start");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [customerToken, setCustomerToken] = useState<string | null>(() => store.get(keys.customer));
  const [profile, setProfile] = useState<Profile | null>(null);
  const [visitorToken, setVisitorToken] = useState<string | null>(() => store.get(keys.visitor));
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [unread, setUnread] = useState(0);
  const socketRef = useRef<Socket | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  const saveVisitor = (t: string | null) => {
    store.set(keys.visitor, t);
    setVisitorToken(t);
  };
  const saveCustomer = (t: string | null) => {
    store.set(keys.customer, t);
    setCustomerToken(t);
    if (!t) setProfile(null);
  };
  const fail = (err: unknown) => setError(err instanceof Error ? err.message : "Something went wrong.");

  // Organization name, and a sign-in link coming back to this page (?crm_login=…).
  useEffect(() => {
    http.call<{ name: string }>(`/${encodeURIComponent(org)}/config`).then((c) => setOrgName(c.name), () => setOrgName(null));
    const url = new URL(location.href);
    const login = url.searchParams.get("crm_login");
    if (login) {
      url.searchParams.delete("crm_login");
      history.replaceState(history.state, "", url.toString());
      setOpen(true);
      http
        .call<{ customerToken: string; profile: Profile }>(`/${encodeURIComponent(org)}/login/verify`, { body: { token: login } })
        .then((r) => {
          saveCustomer(r.customerToken);
          setProfile(r.profile);
          setScreen("cases");
        }, fail);
    }
  }, []);

  // Signed in: load the profile (cases, devices).
  const refreshProfile = () =>
    customerToken
      ? http.call<Profile>("/me", { token: customerToken }).then(setProfile, (err) => {
          if (err instanceof ApiError && err.status === 401) saveCustomer(null);
        })
      : Promise.resolve();
  useEffect(() => {
    void refreshProfile();
  }, [customerToken]);

  // An open chat: load it and connect live. It loads again on every (re)connect, because a message sent
  // while the live connection was down never arrives over it.
  useEffect(() => {
    if (!visitorToken) return;
    let cancelled = false;
    const live: ChatMessage[] = [];
    const load = () =>
      http.call<Conversation>("/conversation", { token: visitorToken }).then(
        (c) => {
          if (cancelled) return;
          setConversation({ ...c, messages: merge(c.messages, live) });
          setScreen((s) => (s === "start" ? "chat" : s));
        },
        // Only a refused token or a deleted chat ends it here; a network problem fixes itself on the next connect.
        (err) => !cancelled && err instanceof ApiError && [401, 404].includes(err.status) && saveVisitor(null),
      );
    void load();
    const socket = io(`${api}/visitor`, { auth: { token: visitorToken }, transports: ["websocket", "polling"] });
    socket.on("connect", () => void load());
    socket.on("message", (m: ChatMessage) => {
      live.push(m);
      setConversation((c) => (c ? { ...c, messages: merge(c.messages, [m]) } : c));
      if (!openRef.current && m.senderType !== "CUSTOMER") setUnread((n) => n + 1);
    });
    socket.on("conversation", (e: { status: ConversationStatus }) => setConversation((c) => (c ? { ...c, status: e.status } : c)));
    socket.on("connect_error", (err) => {
      if (err.message === "unauthorized") saveVisitor(null);
    });
    socketRef.current = socket;
    return () => {
      cancelled = true;
      socket.disconnect();
      socketRef.current = null;
    };
  }, [visitorToken]);

  const startChat = async (input: { name?: string; email?: string; message: string; consent: boolean; deviceId?: string }) => {
    setBusy(true);
    setError(null);
    try {
      const device = input.consent ? captureDevice() : undefined;
      const started = customerToken
        ? await http.call<Started>("/me/conversations", { token: customerToken, body: { message: input.message, deviceId: input.deviceId, device } })
        : await http.call<Started>(`/${encodeURIComponent(org)}/conversations`, {
            body: { name: input.name, email: input.email, message: input.message, device },
          });
      saveVisitor(started.visitorToken);
      setScreen("chat");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const send = (body: string) =>
    new Promise<void>((resolve, reject) => {
      const s = socketRef.current;
      if (!s?.connected) return reject(new Error("Reconnecting… try again in a moment."));
      s.timeout(10_000).emit("message", { body }, (err: Error | null, res?: { ok: boolean; data?: ChatMessage; error?: string }) => {
        if (err) return reject(new Error("Message not sent. Check your connection."));
        if (!res?.ok) return reject(new Error(res?.error ?? "Message not sent."));
        const m = res.data!;
        setConversation((c) => (c ? { ...c, messages: merge(c.messages, [m]) } : c));
        resolve();
      });
    });

  const endChat = () => socketRef.current?.emit("end", {}, () => undefined);

  const newChat = () => {
    saveVisitor(null);
    setConversation(null);
    setScreen(customerToken ? "cases" : "start");
  };

  const resume = async (conversationId: string) => {
    if (!customerToken) return;
    try {
      const r = await http.call<{ visitorToken: string }>(`/me/conversations/${conversationId}/token`, { token: customerToken, method: "POST" });
      setConversation(null);
      saveVisitor(r.visitorToken);
      setScreen("chat");
    } catch (err) {
      fail(err);
    }
  };

  const toggle = () => {
    setOpen((o) => !o);
    setUnread(0);
    setError(null);
  };

  const title = orgName ? `${orgName} support` : "Support";
  return (
    <div class="crm">
      {open && (
        <section class="panel" role="dialog" aria-label={title}>
          <header class="head">
            <div>
              <strong>{title}</strong>
              <span class="sub">{headerLine(screen, conversation)}</span>
            </div>
            <button class="icon" onClick={toggle} aria-label="Close chat">
              ✕
            </button>
          </header>
          {error && (
            <p class="error" role="alert">
              {error}
            </p>
          )}
          {screen === "start" && (
            <StartForm
              signedIn={!!customerToken}
              profile={profile}
              example={example}
              busy={busy}
              onStart={startChat}
              onSignIn={() => setScreen("signin")}
              onCases={() => setScreen("cases")}
            />
          )}
          {screen === "signin" && (
            <SignIn
              busy={busy}
              onBack={() => setScreen("start")}
              onSubmit={async (email) => {
                setBusy(true);
                setError(null);
                try {
                  const back = new URL(location.href);
                  back.searchParams.delete("crm_login");
                  await http.call(`/${encodeURIComponent(org)}/login`, { body: { email, returnUrl: back.toString() } });
                  setScreen("signin-sent");
                } catch (err) {
                  fail(err);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
          {screen === "signin-sent" && (
            <div class="body">
              <p class="lead">Check your email</p>
              <p>If that address has a support history with us, we've sent a sign-in link. It works once and expires in 15 minutes.</p>
              <button class="link" onClick={() => setScreen("start")}>
                Back
              </button>
            </div>
          )}
          {screen === "cases" && (
            <Cases
              profile={profile}
              onResume={resume}
              onNew={() => setScreen("start")}
              onAddDevice={() => setScreen("add-device")}
              onSignOut={() => {
                saveCustomer(null);
                setScreen("start");
              }}
            />
          )}
          {screen === "add-device" && (
            <AddDevice
              busy={busy}
              onCancel={() => setScreen("cases")}
              onSave={async (d) => {
                setBusy(true);
                setError(null);
                try {
                  await http.call("/me/devices", { token: customerToken, body: d });
                  await refreshProfile();
                  setScreen("cases");
                } catch (err) {
                  fail(err);
                } finally {
                  setBusy(false);
                }
              }}
            />
          )}
          {screen === "chat" && <Chat conversation={conversation} onSend={send} onEnd={endChat} onNew={newChat} signedIn={!!customerToken} onCases={() => setScreen("cases")} />}
        </section>
      )}
      <button class="launcher" onClick={toggle} aria-label={open ? "Close chat" : `Chat with ${title}`} aria-expanded={open}>
        {open ? "✕" : "💬"}
        {!open && unread > 0 && <span class="badge">{unread}</span>}
      </button>
    </div>
  );
}

function headerLine(screen: Screen, c: Conversation | null): string {
  if (screen !== "chat" || !c) return "We usually reply in a few minutes";
  if (c.status === "ENDED") return `Chat ended · ${c.caseNumber ?? ""}`;
  const agent = [...c.messages].reverse().find((m) => m.senderType === "AGENT")?.agentName;
  if (c.status === "LIVE") return agent ? `Chatting with ${agent} · ${c.caseNumber}` : `Connected · ${c.caseNumber}`;
  if (c.status === "BOT") return `Virtual assistant · ${c.caseNumber ?? ""}`;
  return `Waiting for an agent · ${c.caseNumber ?? ""}`;
}

function StartForm(props: {
  signedIn: boolean;
  profile: Profile | null;
  example?: WidgetProps["example"];
  busy: boolean;
  onStart: (i: { name?: string; email?: string; message: string; consent: boolean; deviceId?: string }) => void;
  onSignIn: () => void;
  onCases: () => void;
}) {
  const [deviceChoice, setDeviceChoice] = useState<string>("");
  const here = describeDevice(captureDevice());
  return (
    <form
      class="body"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget as HTMLFormElement);
        const choice = String(f.get("device") ?? "");
        props.onStart({
          name: String(f.get("name") ?? ""),
          email: String(f.get("email") ?? ""),
          message: String(f.get("message") ?? ""),
          consent: props.signedIn ? choice === "this" : f.get("consent") === "on",
          deviceId: props.signedIn && choice && choice !== "this" ? choice : undefined,
        });
      }}
    >
      {props.signedIn ? (
        <p class="lead">Hi {props.profile?.firstName ?? "there"}, what can we help with?</p>
      ) : (
        <>
          <p class="lead">Hi! Tell us a little about yourself and what's going on.</p>
          <label>
            Your name
            <input name="name" required maxLength={100} autoComplete="name" defaultValue={props.example?.name} />
          </label>
          <label>
            Email
            <input name="email" type="email" required maxLength={254} autoComplete="email" defaultValue={props.example?.email} />
          </label>
        </>
      )}
      <label>
        How can we help?
        <textarea name="message" required maxLength={4000} rows={4} placeholder="Describe the issue" defaultValue={props.example?.message} />
      </label>
      {props.signedIn ? (
        <label>
          Which device is this about?
          <select name="device" value={deviceChoice} onChange={(e) => setDeviceChoice((e.target as HTMLSelectElement).value)}>
            <option value="">Not device related</option>
            {props.profile?.devices.map((d) => (
              <option key={d.id} value={d.id}>
                {[d.make, d.model].filter(Boolean).join(" ") || d.type.toLowerCase()}
                {d.osName ? ` (${d.osName})` : ""}
              </option>
            ))}
            <option value="this">This device: {here} (shares browser details)</option>
          </select>
        </label>
      ) : (
        <label class="check">
          <input type="checkbox" name="consent" />
          <span>
            Share my browser and device details ({here}) to help troubleshoot
          </span>
        </label>
      )}
      <button class="primary" disabled={props.busy}>
        {props.busy ? "Starting…" : "Start chat"}
      </button>
      {props.signedIn ? (
        <button type="button" class="link" onClick={props.onCases}>
          View my cases
        </button>
      ) : (
        <p class="muted">
          Contacted us before?{" "}
          <button type="button" class="link inline" onClick={props.onSignIn}>
            Sign in
          </button>{" "}
          to see your cases.
        </p>
      )}
    </form>
  );
}

function SignIn({ busy, onSubmit, onBack }: { busy: boolean; onSubmit: (email: string) => void; onBack: () => void }) {
  return (
    <form
      class="body"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(String(new FormData(e.currentTarget as HTMLFormElement).get("email") ?? ""));
      }}
    >
      <p class="lead">Sign in with your email</p>
      <p class="muted">We'll email you a link. No password needed.</p>
      <label>
        Email
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <button class="primary" disabled={busy}>
        {busy ? "Sending…" : "Email me a sign-in link"}
      </button>
      <button type="button" class="link" onClick={onBack}>
        Back
      </button>
    </form>
  );
}

function Cases(props: { profile: Profile | null; onResume: (id: string) => void; onNew: () => void; onAddDevice: () => void; onSignOut: () => void }) {
  const p = props.profile;
  if (!p) return <div class="body muted">Loading…</div>;
  return (
    <div class="body">
      <p class="lead">Hi {p.firstName}</p>
      <button class="primary" onClick={props.onNew}>
        Start a new chat
      </button>
      <h3>Your cases</h3>
      {p.cases.length === 0 && <p class="muted">No cases yet.</p>}
      <ul class="cases">
        {p.cases.map((c) => (
          <li key={c.id}>
            <div class="row">
              <span class="subject">{c.subject}</span>
              <span class="pill">{STATUS_LABEL[c.status] ?? c.status}</span>
            </div>
            <div class="row muted small">
              <span>{c.caseNumber}</span>
              {c.conversation && c.conversation.status !== "ENDED" && (
                <button class="link inline" onClick={() => props.onResume(c.conversation!.id)}>
                  Continue chat
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <h3>Your devices</h3>
      {p.devices.length === 0 && <p class="muted">None saved.</p>}
      <ul class="devices">
        {p.devices.map((d) => (
          <li key={d.id}>
            {[d.make, d.model].filter(Boolean).join(" ") || d.type.toLowerCase()}
            <span class="muted small">{[d.osName, d.osVersion].filter(Boolean).join(" ") || d.browser || ""}</span>
          </li>
        ))}
      </ul>
      <button class="link" onClick={props.onAddDevice}>
        + Add a device
      </button>
      <button class="link" onClick={props.onSignOut}>
        Sign out
      </button>
    </div>
  );
}

function AddDevice({ busy, onSave, onCancel }: { busy: boolean; onSave: (d: Record<string, string>) => void; onCancel: () => void }) {
  return (
    <form
      class="body"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget as HTMLFormElement);
        const d: Record<string, string> = {};
        for (const [k, v] of f.entries()) if (String(v).trim()) d[k] = String(v).trim();
        onSave(d);
      }}
    >
      <p class="lead">Add a device</p>
      <label>
        Type
        <select name="type" required>
          <option value="PHONE">Phone</option>
          <option value="TABLET">Tablet</option>
          <option value="LAPTOP">Laptop</option>
          <option value="DESKTOP">Desktop</option>
          <option value="ROUTER">Router or modem</option>
          <option value="SMART_HOME">Smart home device</option>
          <option value="OTHER">Other</option>
        </select>
      </label>
      <div class="two">
        <label>
          Make
          <input name="make" maxLength={80} placeholder="e.g. Pixel" />
        </label>
        <label>
          Model
          <input name="model" maxLength={80} placeholder="e.g. 9" />
        </label>
      </div>
      <div class="two">
        <label>
          OS
          <input name="osName" maxLength={80} placeholder="e.g. Android" />
        </label>
        <label>
          OS version
          <input name="osVersion" maxLength={40} />
        </label>
      </div>
      <label>
        Serial number <span class="muted">(optional)</span>
        <input name="serialNumber" maxLength={80} />
      </label>
      <button class="primary" disabled={busy}>
        {busy ? "Saving…" : "Save device"}
      </button>
      <button type="button" class="link" onClick={onCancel}>
        Cancel
      </button>
    </form>
  );
}

function Chat(props: {
  conversation: Conversation | null;
  onSend: (body: string) => Promise<void>;
  onEnd: () => void;
  onNew: () => void;
  onCases: () => void;
  signedIn: boolean;
}) {
  const c = props.conversation;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [c?.messages.length]);

  if (!c) return <div class="body muted">Connecting…</div>;
  const ended = c.status === "ENDED";

  const submit = async (e: Event) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setErr(null);
    try {
      await props.onSend(body);
      setText("");
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div class="chat">
      <ol class="messages" ref={listRef} aria-live="polite">
        {c.messages.map((m) =>
          m.senderType === "SYSTEM" ? (
            <li key={m.id} class="system">
              {m.body}
            </li>
          ) : (
            <li key={m.id} class={m.senderType === "CUSTOMER" ? "me" : "them"}>
              {m.senderType !== "CUSTOMER" && <span class="who">{m.senderType === "AI" ? "Assistant" : (m.agentName ?? "Agent")}</span>}
              <span class="bubble">{m.body}</span>
            </li>
          ),
        )}
      </ol>
      {err && <p class="error">{err}</p>}
      {ended ? (
        <div class="ended">
          <p class="muted">This chat has ended. Your case {c.caseNumber} stays open until it's resolved.</p>
          <button class="primary" onClick={props.onNew}>
            {props.signedIn ? "Back to my cases" : "Start a new chat"}
          </button>
        </div>
      ) : (
        <form class="composer" onSubmit={submit}>
          <textarea
            value={text}
            onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) void submit(e);
            }}
            rows={2}
            maxLength={4000}
            placeholder="Type a message"
            aria-label="Message"
          />
          <div class="actions">
            <button type="button" class="link" onClick={props.onEnd}>
              End chat
            </button>
            <button class="primary small" disabled={sending || !text.trim()}>
              Send
            </button>
          </div>
        </form>
      )}
      {props.signedIn && !ended && (
        <button class="link" onClick={props.onCases}>
          My cases
        </button>
      )}
    </div>
  );
}
