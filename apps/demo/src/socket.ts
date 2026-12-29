/** Stands in for `socket.io-client` in the demo build: the same calls the widget makes, answered in the page. */
import { desk } from "./desk.js";

type Handler = (payload: never) => void;
type Ack = (err: Error | null, res?: { ok: boolean; data?: unknown }) => void;

export interface Socket {
  connected: boolean;
  on(event: string, fn: Handler): void;
  emit(event: string, payload: { body?: string }, ack?: (res: unknown) => void): void;
  timeout(ms: number): { emit(event: string, payload: { body: string }, ack: Ack): void };
  disconnect(): void;
}

export function io(): Socket {
  const handlers = new Map<string, Handler>();
  const close = desk.connect((event, payload) => handlers.get(event)?.(payload as never));
  return {
    connected: true,
    on: (event, fn) => void handlers.set(event, fn),
    emit: (event) => event === "end" && desk.end("the customer"),
    timeout: () => ({ emit: (_event, { body }, ack) => ack(null, { ok: true, data: desk.fromCustomer(body) }) }),
    disconnect: () => void close(),
  };
}
