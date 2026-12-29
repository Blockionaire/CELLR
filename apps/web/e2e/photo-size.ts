import { STACK } from "./helpers";
import type { PhotoSize } from "./scan-helpers";

/**
 * A photo size nobody else has, for every photo a test shows the fake model.
 *
 * The fake model (scripts/local-stack/mock-supabase.mjs) tells photos apart by their size: a test says what it
 * answers for a photo of 517 × 587 and asks afterwards how often it was asked about one. It remembers both for as
 * long as the local stack lives. So two photos of one size are one photo to it: the second test's answer replaces
 * the first's, and each counts the other's calls.
 *
 * Every spec used to make its "unique" sizes with a formula of its own (a base, the worker, a counter, the clock),
 * and the formulas met: `scan-sessions-api.spec.ts` on worker 0 and `scan-resolver.spec.ts` on worker 0 both reach
 * a height of 587 with overlapping widths, and in run 50311573229 they made the same 517 × 587 nineteen seconds
 * apart (docs/ultra-sprint/evidence/tst-flake-fixes-2026-12-18.md). A counter in a worker also starts again when
 * the worker is replaced after a failure, and a stack kept running between two local runs remembers the first.
 *
 * So the sizes are handed out where they are remembered: the stack counts, per kind of photo, and never gives a
 * number twice. Here the number becomes a size inside the block of its kind. The blocks do not overlap each other,
 * and no spec uses a fixed size that lies inside one (150 × 200, 300 × 380, 320 × 400, 500 × 700, 512 × 512,
 * 600 × 800, 900 × 1200, 900–920 × 1600, 1177 × 1505 (sprint-s.spec.ts) and 4000 × 3000 or 4000 × 4000 are all
 * outside): keep it that way.
 */
const BLOCKS = {
  /** A label for one scan: the scan specs. About the sizes they always used, upright. */
  label: { width: 410, height: 540, columns: 128, rows: 128 },
  /** A photo of a Bulk Scan batch: e2e/scanner2.spec.ts. */
  batch: { width: 620, height: 720, columns: 128, rows: 128 },
  /** The same, small: for a test that takes many photos and only needs them to be different. */
  small: { width: 200, height: 270, columns: 128, rows: 96 },
  /** A batch photo of the other Scanner 2.0 specs (e2e/scanner2-kit.ts). */
  kit: { width: 1010, height: 1160, columns: 128, rows: 128 },
  /** A label that is really read on the device (e2e/sprint-s.spec.ts draws its lettering for this size). */
  lettered: { width: 1100, height: 1500, columns: 64, rows: 32 },
  /** e2e/sprint-q.spec.ts. */
  feedback: { width: 730, height: 910, columns: 64, rows: 32 },
} as const;

export type PhotoKind = keyof typeof BLOCKS;

/** A size of this kind that no other photo has or had, in this run or an earlier one against the same stack. */
export async function photoSize(kind: PhotoKind): Promise<PhotoSize> {
  const res = await fetch(`${STACK}/__test/openai/size`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ kind }),
  });
  if (!res.ok) throw new Error(`the local stack gave no photo size (${res.status})`);
  const { serial } = (await res.json()) as { serial: number };
  const block = BLOCKS[kind];
  // Never wrapped around: a size used twice is the fault this exists to prevent.
  if (!Number.isInteger(serial) || serial < 0 || serial >= block.columns * block.rows)
    throw new Error(
      `the local stack has handed out every "${kind}" photo size (${serial} of ${block.columns * block.rows}): restart it`,
    );
  return {
    width: block.width + (serial % block.columns),
    height: block.height + Math.floor(serial / block.columns),
  };
}

/** A label photo's size: what most scan specs need. */
export const uniqueSize = () => photoSize("label");
