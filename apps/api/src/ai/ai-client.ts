import Anthropic from "@anthropic-ai/sdk";
import { ScriptedClient } from "./scripted-client.js";

export type CreateParams = Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type ModelMessage = Anthropic.Beta.Messages.BetaMessage;

/** The one call the agent makes. A real model, or the scripted stand-in used by the test suite. */
export interface MessagesClient {
  create(params: CreateParams): Promise<ModelMessage>;
}

export interface AiConfig {
  provider: "anthropic" | "scripted" | "off";
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  maskPii: boolean;
  maxTurns: number;
}

/**
 * AI_PROVIDER: "anthropic" (Claude through the Anthropic SDK), "scripted" (deterministic
 * stand-in for automated tests; never use it for real customers), or "off". Unset: "anthropic"
 * when ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN is set, otherwise off, and chats go straight to
 * people as before.
 */
export function aiConfig(env = process.env): AiConfig {
  const explicit = env.AI_PROVIDER?.trim().toLowerCase();
  const provider =
    explicit === "anthropic" || explicit === "scripted" || explicit === "off"
      ? explicit
      : env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN
        ? "anthropic"
        : "off";
  const effort = (["low", "medium", "high", "xhigh", "max"] as const).find((e) => e === env.AI_EFFORT) ?? "medium";
  return {
    provider,
    model: env.AI_MODEL?.trim() || "claude-opus-5-5",
    effort,
    maskPii: env.AI_MASK_PII === "true",
    maxTurns: Math.max(1, Number(env.AI_MAX_TURNS ?? 8) || 8),
  };
}

export function createClient(cfg: AiConfig): MessagesClient | null {
  if (cfg.provider === "scripted") return new ScriptedClient();
  if (cfg.provider !== "anthropic") return null;
  // Credentials come from the environment (ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ...).
  const client = new Anthropic({ maxRetries: 2, timeout: 60_000 });
  return { create: (params) => client.beta.messages.create(params) };
}
