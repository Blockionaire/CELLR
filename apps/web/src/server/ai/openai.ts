import "server-only";
import { logError, logWarn } from "@/server/log";
import type { AiEnv } from "@/server/env";
import type { AttemptGate } from "./consent";
import { planCall } from "./models";
import type { AiErrorKind, AiResult, AiUsage, GenerateObjectRequest, LlmProvider } from "./types";

type Message = { role: "system" | "user" | "assistant"; content: unknown };

interface ResponsesResponse {
  output?: Array<{
    type?: string;
    status?: string;
    /**
     * A search with what it found (`sources`), or a page the model opened or looked through: its `url` is the address
     * the model asked for, and nothing in the answer says whether that page loaded.
     */
    action?: { type?: string; url?: string | null; sources?: Array<{ url?: string }> };
    content?: Array<{
      type?: string;
      text?: string;
      refusal?: string;
      annotations?: Array<{ type?: string; url?: string }>;
    }>;
  }>;
  model?: string;
  /** Why the answer stops early ("max_output_tokens"). */
  incomplete_details?: { reason?: string } | null;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    input_tokens_details?: { cached_tokens?: number };
  };
}

interface ChatResponse {
  choices?: Array<{ message?: { content?: string | null; refusal?: string | null } }>;
  model?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
}

type OutputItem = NonNullable<ResponsesResponse["output"]>[number];

/** A web call that searched and completed; one that opened a page or looked through it is none. */
const isSearch = (o: OutputItem) =>
  o.type === "web_search_call" && o.status === "completed" && o.action?.type === "search";

/**
 * The pages the provider itself reports: what its completed searches found (`sources`), and the search results it cites
 * under the answer (`url_citation`). NOT the address of an `open_page` or `find_in_page`: the model chose that one, and
 * the documentation does not say that such a call "failed" on a 404, a bot wall or a redirect, only that `status` is the
 * status of the tool call. A page that was opened from a search result is in the list because the search found it.
 */
function reportedPages(output: readonly OutputItem[]): string[] {
  const found = output.flatMap((o) => (isSearch(o) ? (o.action?.sources ?? []) : []));
  const cited = output.flatMap((o) =>
    o.type === "message"
      ? (o.content ?? []).flatMap((c) =>
          (c.annotations ?? []).filter((a) => a.type === "url_citation"),
        )
      : [],
  );
  return [...new Set([...found, ...cited].flatMap(({ url }) => (url ? [url] : [])))];
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

/**
 * With a caller's deadline (`timeLeftMs`), a request (the first or the repair) is only sent when at least this much of
 * it is left: less is rarely enough for a model to answer, it would be paid all the same, and the caller's answer
 * without the model is then the better use of the time. Without a deadline it plays no part.
 */
export const MIN_ATTEMPT_MS = 5_000;

/**
 * The provider's short reason for an error ("insufficient_quota", "rate_limit_exceeded", …), for our log: an
 * account without credit and a busy minute both answer 429, and only this tells them apart. Never its text.
 */
async function providerCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: { code?: unknown; type?: unknown } };
    const code = body.error?.code ?? body.error?.type;
    return typeof code === "string" && /^[a-z0-9_.-]{1,64}$/i.test(code) ? code : null;
  } catch {
    return null;
  }
}

/**
 * An OpenAI-compatible chat endpoint (the base address is configurable, so another host that speaks the same
 * protocol works too). The answer is held to a strict JSON schema, checked again by our own code, and given
 * one chance to repair itself; after that the caller gets a plain "no" and uses its fallback.
 *
 * `gate` (the person's consent, ./consent.ts) is asked immediately before EVERY request this provider sends, the
 * repair included: a no stops it there with `consent`, and what an earlier attempt cost is still in the usage. It is
 * required: the app builds its provider with `getLlmProvider` (./index.ts), for one person; an evaluation script that
 * sends no person's data uses `createEvaluationOpenAiProvider` (./evaluation.ts), whose gate says so by its name.
 */
export function createOpenAiProvider(
  env: AiEnv & { apiKey: string },
  fetcher: typeof fetch,
  gate: AttemptGate,
): LlmProvider {
  return {
    async generateObject<T>(request: GenerateObjectRequest<T>): Promise<AiResult<T>> {
      const { model, reasoningEffort, maxOutputTokens, temperature } = planCall(env, request);
      const started = Date.now();
      // `reported` turns false as soon as a sent request does not come back with its usage numbers.
      const usage: AiUsage = {
        model,
        tokensIn: 0,
        tokensCachedIn: 0,
        tokensOut: 0,
        webSearchCalls: 0,
        latencyMs: 0,
        reported: true,
      };
      /**
       * Adds one answer's usage. A missing usage block, or one without its input or output token count, makes
       * the whole call's cost unknown: incomplete billing numbers are never read as a confirmed 0. A missing
       * cached count only means none are priced as cached (the estimate errs high, never low).
       */
      const count = (
        served: string | undefined,
        tokens: {
          in: number | undefined;
          cached: number | undefined;
          out: number | undefined;
        } | null,
      ) => {
        if (served) usage.servedModel = served;
        const known = (n: number | undefined): n is number =>
          typeof n === "number" && Number.isFinite(n) && n >= 0;
        if (!tokens || !known(tokens.in) || !known(tokens.out)) {
          usage.reported = false;
          if (tokens) {
            usage.tokensIn += known(tokens.in) ? tokens.in : 0;
            usage.tokensOut += known(tokens.out) ? tokens.out : 0;
          }
          return;
        }
        usage.tokensIn += tokens.in;
        usage.tokensCachedIn =
          (usage.tokensCachedIn ?? 0) + (known(tokens.cached) ? tokens.cached : 0);
        usage.tokensOut += tokens.out;
      };
      const done = <R extends AiResult<T>>(result: R): R => {
        usage.latencyMs = Date.now() - started;
        return result;
      };
      const fail = (kind: AiErrorKind): AiResult<T> => done({ ok: false, kind, usage });
      /** A request went out but no usable answer came back: whatever it cost is unknown. */
      const lost = (kind: AiErrorKind): AiResult<T> => {
        usage.reported = false;
        return fail(kind);
      };
      /** The consent check before a request goes out; `sent` says whether an earlier one of this call did. */
      const refused = async (sent: boolean): Promise<AiResult<T> | null> => {
        if (await gate(request.task)) return null;
        if (!sent) usage.notSent = true;
        return fail("consent");
      };
      /**
       * How long the request that is about to be sent may wait: `timeoutMs`, or less when the caller's deadline leaves
       * less. Null when that is under `MIN_ATTEMPT_MS`: it is then not sent. Asked last, after the consent check, since
       * that check and everything before it (an allowance, the budget's hold) took time too.
       */
      const attemptTimeout = (): number | null => {
        const left = request.timeLeftMs?.();
        if (left === undefined) return request.timeoutMs;
        return left < MIN_ATTEMPT_MS ? null : Math.floor(Math.min(request.timeoutMs, left));
      };
      /**
       * Too late for the first request: nothing was sent, so it cost nothing and its hold is settled at zero. To the
       * caller it is the timeout it would have become.
       */
      const tooLate = (): AiResult<T> => {
        usage.notSent = true;
        logWarn("ai_not_sent", { task: request.task, model, reason: "no-time" });
        return fail("timeout");
      };

      // A question that needs today's facts goes through the Responses API with web search: one attempt (a
      // repair would search again and cost as much), the answer held to the same strict schema.
      if (request.webSearch) {
        const no = await refused(false);
        if (no) return no;
        const wait = attemptTimeout();
        if (wait === null) return tooLate();
        let response: Response;
        try {
          response = await fetcher(`${env.baseUrl}/responses`, {
            method: "POST",
            headers: { authorization: `Bearer ${env.apiKey}`, "content-type": "application/json" },
            body: JSON.stringify({
              model,
              input: [
                { role: "system", content: request.system },
                { role: "user", content: request.user },
              ],
              tools: [{ type: "web_search" }],
              ...(request.maxSearches !== undefined ? { max_tool_calls: request.maxSearches } : {}),
              ...(request.requireSearch ? { tool_choice: "required" } : {}),
              include: ["web_search_call.action.sources"],
              max_output_tokens: maxOutputTokens,
              ...(temperature !== undefined ? { temperature } : {}),
              ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
              text: {
                format: {
                  type: "json_schema",
                  name: request.schemaName,
                  strict: true,
                  schema: request.jsonSchema,
                },
              },
            }),
            signal: AbortSignal.timeout(wait),
          });
        } catch (error) {
          const timedOut =
            error instanceof Error &&
            (error.name === "TimeoutError" || error.name === "AbortError");
          if (!timedOut) logError("ai_request_failed", error);
          return lost(timedOut ? "timeout" : "unavailable");
        }
        if (!response.ok) {
          logWarn("ai_http_error", {
            status: response.status,
            code: await providerCode(response),
            task: request.task,
            model,
          });
          return lost(response.status === 429 ? "rate_limited" : "unavailable");
        }
        let body: ResponsesResponse;
        try {
          body = (await response.json()) as ResponsesResponse;
        } catch {
          return lost("unavailable");
        }
        count(
          body.model,
          body.usage
            ? {
                in: body.usage.input_tokens,
                cached: body.usage.input_tokens_details?.cached_tokens,
                out: body.usage.output_tokens,
              }
            : null,
        );
        const items = body.output ?? [];
        usage.webSearchCalls = items.filter((o) => o.type === "web_search_call").length;
        const searched = items.some(isSearch);
        const parts = items.flatMap((o) => (o.type === "message" ? (o.content ?? []) : []));
        if (parts.some((p) => p.type === "refusal")) return fail("refused");
        // Some models can return more than one message item; the answer is the one that fits the schema (each is
        // still fully checked, nothing is merged or loosened).
        for (const part of parts) {
          if (part.type !== "output_text") continue;
          try {
            return done({
              ok: true,
              value: request.parse(JSON.parse(part.text ?? "")),
              usage,
              ...(searched ? { consulted: reportedPages(items) } : {}),
            });
          } catch {
            // try the next one
          }
        }
        // "max_output_tokens" here: the answer was cut off, and paid for (raise the task's room, not the attempts)
        logWarn("ai_invalid_output", {
          task: request.task,
          model,
          cut: body.incomplete_details?.reason ?? null,
        });
        return fail("invalid");
      }

      const messages: Message[] = [
        { role: "system", content: request.system },
        {
          role: "user",
          content: [
            { type: "text", text: request.user },
            ...(request.images ?? []).map((image) => ({
              type: "image_url",
              image_url: {
                url: `data:${image.mime};base64,${toBase64(image.bytes)}`,
                detail: "high",
              },
            })),
          ],
        },
      ];

      for (let attempt = 1; attempt <= 2; attempt++) {
        // asked again right before each request: a withdrawal during the first stops the repair
        const no = await refused(attempt > 1);
        if (no) return no;
        const wait = attemptTimeout();
        if (wait === null) {
          if (attempt === 1) return tooLate();
          // Too late for the repair: the answer stays the invalid one, with what the first attempt really used.
          logWarn("ai_invalid_output", { task: request.task, model, repair: "no-time" });
          return fail("invalid");
        }
        let response: Response;
        try {
          response = await fetcher(`${env.baseUrl}/chat/completions`, {
            method: "POST",
            headers: { authorization: `Bearer ${env.apiKey}`, "content-type": "application/json" },
            body: JSON.stringify({
              model,
              messages,
              max_completion_tokens: maxOutputTokens,
              ...(temperature !== undefined ? { temperature } : {}),
              ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
              response_format: {
                type: "json_schema",
                json_schema: { name: request.schemaName, strict: true, schema: request.jsonSchema },
              },
            }),
            signal: AbortSignal.timeout(wait),
          });
        } catch (error) {
          const timedOut =
            error instanceof Error &&
            (error.name === "TimeoutError" || error.name === "AbortError");
          if (!timedOut) logError("ai_request_failed", error);
          return lost(timedOut ? "timeout" : "unavailable");
        }

        if (!response.ok) {
          // Only the provider's short code goes in our log, never its text; the person gets a plain fallback.
          logWarn("ai_http_error", {
            status: response.status,
            code: await providerCode(response),
            task: request.task,
            model,
          });
          return lost(response.status === 429 ? "rate_limited" : "unavailable");
        }

        let body: ChatResponse;
        try {
          body = (await response.json()) as ChatResponse;
        } catch {
          return lost("unavailable");
        }
        count(
          body.model,
          body.usage
            ? {
                in: body.usage.prompt_tokens,
                cached: body.usage.prompt_tokens_details?.cached_tokens,
                out: body.usage.completion_tokens,
              }
            : null,
        );
        const message = body.choices?.[0]?.message;
        if (message?.refusal) return fail("refused");
        const content = message?.content ?? "";

        try {
          return done({ ok: true, value: request.parse(JSON.parse(content)), usage });
        } catch (problem) {
          if (attempt === 2) {
            logWarn("ai_invalid_output", { task: request.task, model });
            return fail("invalid");
          }
          // One repair: show the model what was wrong with its own answer.
          messages.push(
            { role: "assistant", content },
            {
              role: "user",
              content: `That answer could not be used (${problem instanceof Error ? problem.message.slice(0, 300) : "invalid"}). Reply again with only the corrected JSON.`,
            },
          );
        }
      }
      return fail("invalid");
    },
  };
}
