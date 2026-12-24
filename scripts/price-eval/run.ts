/**
 * How often the price look-up finds a sourced price: 30 well-known wines, asked once. See README.md.
 *
 *   pnpm price:eval                                  what it would ask and cost; sends nothing
 *   pnpm price:eval replay                           saved answers through the old and the new check; sends nothing
 *   pnpm price:eval ask --phase old|new --owner-approved --max-usd 2 --key-file <file>       PAID
 *
 * The paid step talks to OpenAI and to nothing else: no database, no Vercel, no server of CELLR's.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { createEvaluationOpenAiProvider } from "@/server/ai/evaluation";
import { getAiEnv } from "@/server/env";
import { ask, reservationFor, type Saved } from "./ask";
import { APPROVED_USD_MICRO, openLedger } from "./ledger";
import { permission } from "./permission";
import { asReleased, compare, hardest, report } from "./report";
import { tracing } from "./trace";
import type { Phase } from "./versions";
import { WINES } from "./wines";

/** Ignored by Git. One fixed place, so that no run can start a ledger of its own. */
const DATA = path.resolve(import.meta.dirname, "../../eval/price");
const ANSWERS = path.join(DATA, "answers");
const LEDGER = path.join(DATA, "ledger.jsonl");
const NEW_WINES = 15;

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
// The shell's own key is never used: only the one in the file that is named on purpose.
const env = { ...getAiEnv(), apiKey: null };
const command = positionals[0] ?? "plan";

if (command === "plan") {
  const most = (phase: Phase, wines = WINES) =>
    wines.reduce((sum, w) => sum + reservationFor(env, phase, w), 0) / 1e6;
  for (const w of WINES) console.log(`${w.group}: ${w.producer} ${w.wine} ${w.year ?? "NV"}`);
  console.log(
    `\nModel ${env.chatModel}. Held at most: $${most("old").toFixed(2)} for the old prompt on ${WINES.length} wines and ` +
      `$${most("new", WINES.slice(0, NEW_WINES)).toFixed(2)} for the new one on ${NEW_WINES}; ` +
      `it stops at $${(APPROVED_USD_MICRO / 1e6).toFixed(2)} for all runs together, failed calls included. ` +
      `Spent so far: $${(openLedger(LEDGER, APPROVED_USD_MICRO).spent() / 1e6).toFixed(3)}. Nothing was sent.`,
  );
} else if (command === "replay") {
  const reference = path.join(DATA, "reference.json");
  const prices = existsSync(reference)
    ? (JSON.parse(readFileSync(reference, "utf8")) as Record<string, number>)
    : {};
  const [old, fresh] = [savedOf("old"), savedOf("new")];
  const text = [
    report("Before: old prompt, old check", old, "old", prices),
    report("Only the check changed: old prompt, new check", old, "new", prices),
    report("New prompt, new check, on the hardest wines", fresh, "new", prices),
    report(
      "PASS MARK: every wine as the new version shows it",
      asReleased(old, fresh),
      "new",
      prices,
    ),
    compare(old, fresh),
  ].join("\n");
  if (existsSync(DATA)) writeFileSync(path.join(DATA, "report.md"), text);
  console.log(text);
} else if (command === "ask") {
  const allowed = permission({
    phase: args.phase,
    ownerApproved: args["owner-approved"],
    maxUsd: args["max-usd"],
    key: args["key-file"] ? readFileSync(args["key-file"], "utf8") : null,
  });
  if (!allowed.ok) {
    console.error(`Nothing was sent. ${allowed.why}`);
    process.exit(1);
  }
  const old = savedOf("old");
  if (allowed.phase === "new" && old.length === 0) {
    console.error(
      "Nothing was sent. The old prompt goes first: it decides which wines are the hardest.",
    );
    process.exit(1);
  }
  mkdirSync(ANSWERS, { recursive: true });
  const ledger = openLedger(LEDGER, allowed.maxMicro);
  const traced = tracing(fetch);
  const ended = await ask({
    env,
    provider: createEvaluationOpenAiProvider({ ...env, apiKey: allowed.key }, traced.fetcher),
    trace: traced.last,
    phase: allowed.phase,
    wines: allowed.phase === "old" ? WINES : hardest(old, NEW_WINES),
    ledger,
    has: (phase, id) => existsSync(fileOf(phase, id)),
    save: (s) => writeFileSync(fileOf(s.phase, s.id), JSON.stringify(s, null, 1)),
    say: (line) => console.log(line),
  });
  console.log(
    `Ended: ${ended}. ${ledger.calls()} calls, $${(ledger.spent() / 1e6).toFixed(3)} in all.`,
  );
} else {
  console.error(`Unknown command "${command}": plan, ask or replay.`);
  process.exit(1);
}
