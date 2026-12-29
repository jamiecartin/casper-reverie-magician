/** Answers the few API requests the widget makes in the demo, in the page. Nothing leaves the browser. */
import { desk } from "./desk.js";

export const DEMO_API = "https://demo.invalid";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

export function answer(path: string, body: Record<string, string>): Response {
  if (path === "/demo/config") return json({ name: "Demo Support Co", slug: "demo" });
  if (path === "/demo/conversations") {
    const c = desk.start(body.name ?? "", body.message ?? "");
    return json({ conversationId: "demo", caseNumber: c.number, visitorToken: "demo" }, 201);
  }
  if (path === "/conversation" && desk.current) {
    const { chat, number, messages } = desk.current;
    return json({ id: "demo", status: chat, caseNumber: number, messages });
  }
  if (path === "/conversation") return json({ message: "No chat yet" }, 401);
  return json({ message: "Customer sign-in needs the full app: it emails a link. Start a chat here instead." }, 400);
}

export function install() {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith(DEMO_API)) return real(input, init);
    return answer(url.slice(`${DEMO_API}/widget`.length), init?.body ? JSON.parse(String(init.body)) : {});
  };
}
