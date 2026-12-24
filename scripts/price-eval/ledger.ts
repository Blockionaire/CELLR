import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

/** What the owner approved for this test, all runs together, in micro-USD ($2.00). Not an option: only a commit changes it. */
export const APPROVED_USD_MICRO = 2_000_000;

/** A call that is about to be sent, with the most it should cost; or, by its number, what it did cost. */
type Line =
  { n: number; call: string; at: string; reservedMicro: number } | { n: number; costMicro: number };

const amount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** What each call counts for, in order: its cost when that is known, else everything that was held for it. */
function read(path: string): number[] {
  if (!existsSync(path)) return [];
  const counts: number[] = [];
  try {
    for (const text of readFileSync(path, "utf8").split("\n").filter(Boolean)) {
      const line = JSON.parse(text) as Partial<Record<string, unknown>>;
      if (line.n === counts.length && amount(line.reservedMicro)) counts.push(line.reservedMicro);
      else if (amount(line.n) && line.n < counts.length && amount(line.costMicro))
        counts[line.n] = line.costMicro;
      else throw new Error("not a line of this ledger");
    }
  } catch {
    throw new Error("The ledger cannot be read. Nothing is sent until it is right.");
  }
  return counts;
}

/**
 * What was spent, on disk, only ever added to, so every run counts towards the same total. A call is written down BEFORE
 * it is sent: one that fails, times out or ends with the machine counts in full. A ledger that cannot be read stops
 * everything.
 */
export function openLedger(path: string, maxMicro: number, now = () => new Date()) {
  if (!(maxMicro > 0 && maxMicro <= APPROVED_USD_MICRO))
    throw new Error(`The ceiling must be above $0 and at most $${APPROVED_USD_MICRO / 1e6}.`);
  const counts = read(path);
  const write = (line: Line) => {
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(line)}\n`);
  };
  const spent = () => counts.reduce((sum, c) => sum + c, 0);
  return {
    spent,
    calls: () => counts.length,
    /** Holds room for one call; null when it does not fit, and then it must not be sent. */
    reserve(call: string, reservedMicro: number) {
      if (!(reservedMicro > 0) || spent() + reservedMicro > maxMicro) return null;
      const n = counts.length;
      write({ n, call, at: now().toISOString(), reservedMicro });
      counts.push(reservedMicro);
      return {
        /**
         * What it cost by the usage the provider reported; null: unknown, it keeps counting in full. False when it cost
         * more than was held: the bound was wrong, so nothing more may be sent.
         */
        settle(costMicro: number | null): boolean {
          if (costMicro === null) return true;
          counts[n] = costMicro;
          write({ n, costMicro });
          return costMicro <= reservedMicro;
        },
      };
    },
  };
}
export type Ledger = ReturnType<typeof openLedger>;
