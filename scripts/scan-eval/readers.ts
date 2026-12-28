import type Anthropic from "@anthropic-ai/sdk";
import { parseLabelExtraction } from "@/server/ai/prompts/label-extraction";
import {
  LABEL_EXTRACTION_SCHEMA,
  LABEL_EXTRACTION_SYSTEM,
  LABEL_EXTRACTION_USER,
  LABEL_EXTRACTION_VERSION,
} from "@/server/ai/prompts/label-extraction";
import { planCall } from "@/server/ai/models";
import { createOpenAiProvider } from "@/server/ai/openai";
import { costOf, priceOf } from "@/server/ai/pricing";
import type { GenerateObjectRequest } from "@/server/ai/types";
import type { AiEnv } from "@/server/env";
import {
  LABEL_V3_MAX_OUTPUT,
  LABEL_V3_SCHEMA,
  LABEL_V3_SYSTEM,
  LABEL_V3_USER,
  LABEL_V3_VERSION,
  parseLabelV3,
} from "./label-v3";
import type { Purse } from "./purse";

/**
 * WHO READS THE PHOTO in the side-by-side (compare.ts): a prompt with a model. Each request is one attempt: no repair,
 * no retry, no web search; and none goes out before its highest cost is set aside (purse.ts).
 *
 * The OpenAI side is the app's own provider with the app's own request. Claude is for this evaluation only: the app
 * has no Claude provider, and nothing under apps/ imports this folder.
 */
export const PROMPTS = {
  v2: {
    version: LABEL_EXTRACTION_VERSION,
    system: LABEL_EXTRACTION_SYSTEM,
    user: LABEL_EXTRACTION_USER,
    schema: LABEL_EXTRACTION_SCHEMA as Record<string, unknown>,
    parse: parseLabelExtraction as (value: unknown) => unknown,
    // the app's own (server/scans/service.ts)
    maxOutputTokens: 800,
  },
  v3: {
    version: LABEL_V3_VERSION,
    system: LABEL_V3_SYSTEM,
    user: LABEL_V3_USER,
    schema: LABEL_V3_SCHEMA as Record<string, unknown>,
    parse: parseLabelV3 as (value: unknown) => unknown,
    maxOutputTokens: LABEL_V3_MAX_OUTPUT,
  },
} as const;
export type PromptName = keyof typeof PROMPTS;

export interface Reader {
  prompt: PromptName;
  model: "gpt-6-luna" | "claude-haiku-5-5";
  effort: "none" | "low";
}

/** The readers that cost money. (C and F are B and E once more with the app's place and grape rules: no request.) */
export const READERS: Record<string, Reader> = {
  A: { prompt: "v2", model: "gpt-6-luna", effort: "none" },
  B: { prompt: "v3", model: "gpt-6-luna", effort: "none" },
  D: { prompt: "v2", model: "claude-haiku-5-5", effort: "none" },
  E: { prompt: "v3", model: "claude-haiku-5-5", effort: "none" },
  G: { prompt: "v3", model: "gpt-6-luna", effort: "low" },
};

export interface Reading {
  /** The model's answer, checked against the prompt's own shape; null when there is none. */
  answer: unknown;
  /** Why there is no answer. */
  failed: string | null;
  tokensIn: number;
  tokensOut: number;
  ms: number;
  /** Micro-dollars; null when the provider did not say what was used. */
  cost: number | null;
}

const TIMEOUT_MS = 60_000;
/** More than either provider counts for one picture of 1600 px. */
const PICTURE_TOKENS = 8_000;

/** Claude Haiku 5.5, prompts up to 100K tokens, in micro-dollars per token (checked 2026-12-10). */
const HAIKU = { input: 0.1, output: 0.5 };

const envFor = (reader: Reader, apiKey: string): AiEnv & { apiKey: string } => ({
  apiKey,
  baseUrl: "https://api.openai.com/v1",
  visionModel: reader.model,
  chatModel: reader.model,
  adviceModel: reader.model,
  reasoningEffort: reader.effort,
});

const requestFor = (reader: Reader, photo: Uint8Array): GenerateObjectRequest<unknown> => {
  const prompt = PROMPTS[reader.prompt];
  return {
    task: "label_extraction",
    model: "vision",
    system: prompt.system,
    user: prompt.user,
    images: [{ mime: "image/jpeg", bytes: photo }],
    schemaName: "wine_label",
    jsonSchema: prompt.schema,
    parse: prompt.parse,
    maxOutputTokens: prompt.maxOutputTokens,
    timeoutMs: TIMEOUT_MS,
  };
};

/** The most one request of this reader can cost, in micro-dollars: every character a token, the whole answer used. */
export function mostItCosts(reader: Reader): number {
  const prompt = PROMPTS[reader.prompt];
  const input =
    PICTURE_TOKENS +
    prompt.system.length +
    prompt.user.length +
    JSON.stringify(prompt.schema).length;
  const claude = reader.model === "claude-haiku-5-5";
  const price = claude ? HAIKU : priceOf(reader.model)!;
  const output = claude
    ? prompt.maxOutputTokens
    : planCall(envFor(reader, ""), requestFor(reader, new Uint8Array())).maxOutputTokens;
  return Math.ceil(input * price.input + output * price.output);
}

/** The part of the Claude client that is used: the dry run and the tests give their own. */
export type ClaudeClient = { messages: Pick<Anthropic["messages"], "create"> };

export interface Lines {
  openAiKey: string;
  fetcher: typeof fetch;
  /** Must not retry by itself (`maxRetries: 0`): a second attempt would be paid without being set aside. */
  claude: ClaudeClient;
}

async function askOpenAi(reader: Reader, photo: Uint8Array, lines: Lines): Promise<Reading> {
  let sent = false;
  const provider = createOpenAiProvider(
    envFor(reader, lines.openAiKey),
    lines.fetcher,
    // fixtures, nobody's data: no consent to ask. One attempt: the repair is refused here.
    async () => {
      const first = !sent;
      sent = true;
      return first;
    },
  );
  const result = await provider.generateObject(requestFor(reader, photo));
  const { usage } = result;
  return {
    answer: result.ok ? result.value : null,
    // "consent" is the refused second attempt: the first answer did not have the right shape
    failed: result.ok ? null : result.kind === "consent" ? "invalid" : result.kind,
    tokensIn: usage.tokensIn,
    tokensOut: usage.tokensOut,
    ms: usage.latencyMs,
    cost: costOf(usage).usdMicro,
  };
}

async function askClaude(reader: Reader, photo: Uint8Array, lines: Lines): Promise<Reading> {
  const prompt = PROMPTS[reader.prompt];
  const started = Date.now();
  const none = (failed: string): Reading => ({
    answer: null,
    failed,
    tokensIn: 0,
    tokensOut: 0,
    ms: Date.now() - started,
    cost: null,
  });
  let message: Anthropic.Message;
  try {
    message = await lines.claude.messages.create(
      {
        model: reader.model,
        max_tokens: prompt.maxOutputTokens,
        thinking: { type: "disabled" },
        system: prompt.system,
        output_config: { format: { type: "json_schema", schema: prompt.schema } },
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: "image/jpeg",
                  data: Buffer.from(photo).toString("base64"),
                },
              },
              { type: "text", text: prompt.user },
            ],
          },
        ],
      },
      { timeout: TIMEOUT_MS, maxRetries: 0 },
    );
  } catch (error) {
    // the kind only: never the provider's text, which may quote the request
    const status = (error as { status?: unknown }).status;
    return none(typeof status === "number" ? `http ${status}` : "unavailable");
  }
  const { usage } = message;
  const tokensIn =
    usage.input_tokens +
    (usage.cache_creation_input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0);
  const reading: Reading = {
    answer: null,
    failed: null,
    tokensIn,
    tokensOut: usage.output_tokens,
    ms: Date.now() - started,
    cost: Math.ceil(tokensIn * HAIKU.input + usage.output_tokens * HAIKU.output),
  };
  // refused, cut off, or not in the shape asked for
  if (message.stop_reason !== "end_turn")
    return { ...reading, failed: message.stop_reason ?? "invalid" };
  try {
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return { ...reading, answer: prompt.parse(JSON.parse(text)) };
  } catch {
    return { ...reading, failed: "invalid" };
  }
}

/** One photo, one reader, one attempt; paid for from the purse, which throws when there is not enough left. */
export async function readPhoto(
  id: string,
  reader: Reader,
  photo: Uint8Array,
  lines: Lines,
  purse: Purse,
): Promise<Reading> {
  purse.hold(id, mostItCosts(reader));
  const reading = await (reader.model === "claude-haiku-5-5" ? askClaude : askOpenAi)(
    reader,
    photo,
    lines,
  );
  purse.settle(id, reading.cost);
  return reading;
}
