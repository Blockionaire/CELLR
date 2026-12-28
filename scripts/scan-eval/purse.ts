import { appendFileSync, existsSync, readFileSync } from "node:fs";

/**
 * THE STOP ON THE MONEY. Before a request goes out, the most it can cost is set aside; it only goes when what was
 * spent, what is set aside and this request together stay under the limit. Afterwards the real cost takes its place;
 * a request whose usage never came back keeps the whole amount. Amounts in micro-dollars.
 *
 * Every step is a line added to a file, so a second run goes on where the first one stopped and the limit is one
 * limit. Lines are only ever added: nothing is lost when a run is cut off.
 */
type Line = { hold: string; most: number } | { settle: string; cost: number };

/** An amount that is no number would make every comparison with the limit false, and the stop with it. */
const amount = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
function lineOf(value: unknown): Line {
  const line = value as Partial<{
    hold: string;
    most: number;
    settle: string;
    cost: number;
  }> | null;
  if (typeof line?.hold === "string" && amount(line.most)) return line as Line;
  if (typeof line?.settle === "string" && amount(line.cost)) return line as Line;
  throw new Error("A line about the money cannot be read. Stopped.");
}

export class PurseEmpty extends Error {
  constructor() {
    super("The limit is reached: no more requests.");
    this.name = "PurseEmpty";
  }
}

export function openPurse(file: string | null, limit: number) {
  let spent = 0;
  /** By request: what is set aside while it runs, or for good when its cost never came back. */
  const held = new Map<string, number>();
  const apply = (line: Line) => {
    if ("hold" in line) held.set(line.hold, line.most);
    else {
      held.delete(line.settle);
      spent += line.cost;
    }
  };
  // a line that cannot be read is an error, never a fresh start
  if (file && existsSync(file))
    for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean))
      apply(lineOf(JSON.parse(line)));
  const write = (line: Line) => {
    lineOf(line);
    if (file) appendFileSync(file, `${JSON.stringify(line)}\n`);
    apply(line);
  };
  const total = () => [...held.values()].reduce((a, b) => a + b, spent);
  return {
    total,
    left: () => limit - total(),
    /** Sets the most this request can cost aside, or throws; written down before the request goes out. */
    hold(id: string, most: number) {
      if (held.has(id)) throw new Error(`"${id}" is already set aside.`);
      if (!Number.isFinite(most) || most <= 0) throw new Error("A request needs a highest cost.");
      if (!(total() + most <= limit)) throw new PurseEmpty();
      write({ hold: id, most });
    },
    /** The real cost; null when it is not known (the amount set aside then stays). */
    settle(id: string, cost: number | null) {
      const most = held.get(id);
      if (most === undefined) throw new Error(`Nothing is set aside for "${id}".`);
      if (cost === null) return;
      write({ settle: id, cost: Math.ceil(cost) });
      // the estimate was no upper limit after all: stop rather than trust the next one
      if (cost > most) throw new Error(`"${id}" cost more than was set aside. Stopped.`);
    },
  };
}
export type Purse = ReturnType<typeof openPurse>;
