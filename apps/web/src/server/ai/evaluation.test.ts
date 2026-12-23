import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/log", () => ({ logError: vi.fn(), logWarn: vi.fn(), logInfo: vi.fn() }));

import { createEvaluationOpenAiProvider, NO_PERSON_EVALUATION_ONLY } from "./evaluation";

const SRC = path.resolve(import.meta.dirname, "../..");
const HERE = path.resolve(import.meta.dirname);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("the evaluation-only provider", () => {
  it("is used by no code of the app: only this folder (and tests) may build one", () => {
    const users = files(SRC)
      .filter((file) => path.dirname(file) !== HERE)
      .filter((file) =>
        /ai\/evaluation["']|getEvaluationLlmProvider|createEvaluationOpenAiProvider|NO_PERSON_EVALUATION_ONLY/.test(
          readFileSync(file, "utf8"),
        ),
      )
      .map((file) => path.relative(SRC, file));
    expect(users).toEqual([]);
  }, 60_000); // reads every source file

  it("the app's own provider needs a gate: the constructor has no default for it", () => {
    const source = readFileSync(path.join(HERE, "openai.ts"), "utf8").replace(/\r\n/g, "\n");
    expect(source).toMatch(/\n {2}fetcher: typeof fetch,\n {2}gate: AttemptGate,\n\): LlmProvider/);
  });

  it("says by its name that nobody's consent is asked, and sends", async () => {
    expect(await NO_PERSON_EVALUATION_ONLY("label_extraction")).toBe(true);
    let sent = 0;
    const provider = createEvaluationOpenAiProvider(
      {
        apiKey: "sk-test",
        baseUrl: "https://ai.example/v1",
        visionModel: "v",
        chatModel: "c",
        adviceModel: "c",
        reasoningEffort: "none",
      },
      (async () => {
        sent += 1;
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
            usage: { prompt_tokens: 1, completion_tokens: 1 },
          }),
          { status: 200 },
        );
      }) as unknown as typeof fetch,
    );
    await provider.generateObject({
      task: "label_extraction",
      model: "chat",
      system: "s",
      user: "u",
      schemaName: "x",
      jsonSchema: { type: "object" },
      parse: (v: unknown) => v,
      timeoutMs: 1000,
    } as never);
    expect(sent).toBeGreaterThan(0);
  });
});
