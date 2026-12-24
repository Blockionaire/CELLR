/**
 * How often the price look-up finds a sourced price: 30 well-known wines, asked once per prompt. See README.md.
 *
 *   pnpm price:eval                                  what it would ask and cost; sends nothing
 *   pnpm price:eval replay                           saved answers through the checks, and PASS or FAIL; sends nothing
 *   pnpm price:eval ask --phase new|old --owner-approved --max-usd 1.9 --key-file <file>       PAID
 *
 * The paid step talks to OpenAI and to nothing else: no database, no Vercel, no server of CELLR's.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { createEvaluationOpenAiProvider } from "@/server/ai/evaluation";
import { getAiEnv } from "@/server/env";
import { ask, reservationFor, type Saved } from "./ask";
import { APPROVED_USD_MICRO, openLedger } from "./ledger";
import { takeLock } from "./lock";
import { isInside, permission } from "./permission";
import { readReference } from "./reference";
import { compare, report, verdict } from "./report";
import { APP_DEFAULTS as env, shellDiffers } from "./settings";
import { tracing } from "./trace";
import type { Phase } from "./versions";
import { IN_ORDER } from "./wines";

/** Ignored by Git. One fixed place, so that no run can start a ledger of its own. */
const DATA = path.resolve(import.meta.dirname, "../../eval/price");
const ANSWERS = path.join(DATA, "answers");
const LEDGER = path.join(DATA, "ledger.jsonl");
/** The reference prices, kept here (./reference.ts). */
const PRICES = path.join(DATA, "reference.json");
const LOCK = path.join(DATA, "running.lock");
/** The addresses found to be about another wine or vintage, as a JSON list; `[]` when someone looked and found none. */
const WRONG_PAGES = path.join(DATA, "wrong-pages.json");

const fileOf = (phase: Phase, id: string) => path.join(ANSWERS, `${phase}--${id}.json`);
const savedOf = (phase: Phase): Saved[] =>
  existsSync(ANSWERS)
    ? readdirSync(ANSWERS)
        .filter((f) => f.startsWith(`${phase}--`) && f.endsWith(".json"))
        .map((f) => JSON.parse(readFileSync(path.join(ANSWERS, f), "utf8")) as Saved)
    : [];

const { values: args, positionals } = parseArgs({
  options: {
    phase: { type: "string" },
    "owner-approved": { type: "boolean", default: false },
    "max-usd": { type: "string" },
    "key-file": { type: "string" },
  },
  allowPositionals: true,
});
const command = positionals[0] ?? "plan";

if (command === "plan") {
  const most = (phase: Phase) =>
    IN_ORDER.reduce((sum, w) => sum + reservationFor(env, phase, w), 0) / 1e6;
  for (const w of IN_ORDER)
    console.log(`${w.id} (${w.group}): ${w.producer} ${w.wine} ${w.year ?? "NV"}`);
  console.log(
    `\nModel ${env.chatModel}. Held at most: $${most("new").toFixed(2)} for the new prompt on all ${IN_ORDER.length} wines, asked first; ` +
      `then the old one on as many as the rest pays for ($${most("old").toFixed(2)} for all). ` +
      `It stops at $${(APPROVED_USD_MICRO / 1e6).toFixed(2)} for all runs together, failed calls included. ` +
      `Spent so far: $${(openLedger(LEDGER, APPROVED_USD_MICRO).spent() / 1e6).toFixed(3)}. Nothing was sent.`,
  );
} else if (command === "replay") {
  const byHand = (file: string): unknown =>
    existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  const prices = readReference(byHand(PRICES) ?? {});
  const wrong = byHand(WRONG_PAGES) as string[] | null;
  const [old, fresh] = [savedOf("old"), savedOf("new")];
  const text = [
    verdict(
      fresh,
      prices,
      wrong,
      existsSync(PRICES)
        ? createHash("sha256").update(readFileSync(PRICES)).digest("hex")
        : undefined,
    ),
    report("New prompt, new check: every wine", fresh, "new", prices),
    report("To compare: old prompt, old check", old, "old", prices),
    report("To compare: old prompt, new check", old, "new", prices),
    compare(old, fresh),
  ].join("\n");
  if (existsSync(DATA)) writeFileSync(path.join(DATA, "report.md"), text);
  console.log(text);
} else if (command === "ask") {
  const allowed = permission({
    phase: args.phase,
    ownerApproved: args["owner-approved"],
    maxUsd: args["max-usd"],
    shellDiffers: shellDiffers(getAiEnv()),
    keyInRepository:
      args["key-file"] !== undefined &&
      isInside(path.resolve(import.meta.dirname, "../.."), realpathSync(args["key-file"])),
    // the shell's own key is never used: only the one in the file that is named on purpose
    key: args["key-file"] ? readFileSync(args["key-file"], "utf8") : null,
  });
  if (!allowed.ok) {
    console.error(`Nothing was sent. ${allowed.why}`);
    process.exit(1);
  }
  const missing = IN_ORDER.length - savedOf("new").length;
  if (allowed.phase === "old" && missing > 0) {
    console.error(
      `Nothing was sent. The new prompt goes first, on every wine: ${missing} still to ask.`,
    );
    process.exit(1);
  }
  mkdirSync(ANSWERS, { recursive: true });
  const giveBack = takeLock(LOCK);
  try {
    const ledger = openLedger(LEDGER, allowed.maxMicro);
    const traced = tracing(fetch);
    const ended = await ask({
      env,
      provider: createEvaluationOpenAiProvider({ ...env, apiKey: allowed.key }, traced.fetcher),
      trace: traced.last,
      httpStatus: traced.status,
      phase: allowed.phase,
      wines: IN_ORDER,
      ledger,
      has: (phase, id) => existsSync(fileOf(phase, id)),
      save: (s) => writeFileSync(fileOf(s.phase, s.id), JSON.stringify(s, null, 1)),
      say: (line) => console.log(line),
    });
    console.log(
      `Ended: ${ended}. ${ledger.calls()} calls, $${(ledger.spent() / 1e6).toFixed(3)} in all.`,
    );
  } finally {
    giveBack();
  }
} else {
  console.error(`Unknown command "${command}": plan, ask or replay.`);
  process.exit(1);
}
