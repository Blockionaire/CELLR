import {
  COMPARED,
  compareWithToday,
  tally,
  total,
  VERDICTS,
  type Judged,
  type KeyPhoto,
} from "./compare-score";
import { COLUMNS, filledIn, judgePhoto, type Column } from "./columns";
import { READERS, type Reading } from "./readers";

/** By "reader/photo/round". */
export type Answers = Map<string, Reading>;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? null : sorted[Math.floor((sorted.length - 1) / 2)]!;
};
const row = (cells: ReadonlyArray<string | number>) => `| ${cells.join(" | ")} |`;
const table = (head: string[], rows: Array<ReadonlyArray<string | number>>) =>
  [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");

/**
 * The report. `numbers` holds counts only and can be shown anywhere; `full` adds every value that was wrong or not
 * sure, and stays in the folder with the photos.
 */
export function compareReport(input: {
  key: ReadonlyMap<number, KeyPhoto>;
  pilot: readonly number[];
  answers: Answers;
  candidate: string;
  /** Whether the key and the scoring are still the ones of the start (plan.ts). */
  note: string;
  dry: boolean;
}): { numbers: string; full: string } {
  const { key, pilot, answers } = input;
  const all = [...key.keys()].sort((a, b) => a - b);
  const others = all.filter((n) => !pilot.includes(n));

  /** A column's outcome on these photos in one round; null when the reader has not answered all of them yet. */
  const judged = (column: Column, photos: readonly number[], round: number): Judged[] | null => {
    const { prompt } = READERS[column.reader]!;
    const found = photos.map((n) => answers.get(`${column.reader}/${n}/${round}`));
    if (photos.length === 0 || found.some((r) => !r)) return null;
    return photos.flatMap((n, i) =>
      judgePhoto(n, key.get(n)!, filledIn(found[i]!.answer, prompt, column)),
    );
  };

  const part = (title: string, photos: readonly number[]) => {
    const columns = COLUMNS.flatMap((column) => {
      const outcome = judged(column, photos, 1);
      return outcome ? [{ column, outcome, counts: tally(outcome) }] : [];
    });
    if (columns.length === 0) return "";
    const today = columns.find((c) => c.column.name === "A")?.counts;
    const overall = table(
      [
        "",
        "",
        "wrong countries",
        "wrong",
        "of which the app points at",
        ...VERDICTS.filter((v) => v !== "wrong"),
        "against today",
      ],
      columns.map(({ column, outcome, counts }) => {
        const verdict = today && column.name !== "A" ? compareWithToday(today, counts) : null;
        return [
          column.name,
          column.what,
          counts.country.wrong,
          total(counts, "wrong"),
          outcome.filter((j) => j.flagged).length,
          ...VERDICTS.filter((v) => v !== "wrong").map((v) => total(counts, v)),
          verdict ? [verdict.better ? "better" : "not better", ...verdict.why].join("; ") : "",
        ];
      }),
    );
    const byField = table(
      ["wrong / missed / right", ...COMPARED],
      columns.map(({ column, counts }) => [
        column.name,
        ...COMPARED.map((f) => `${counts[f].wrong} / ${counts[f].missed} / ${counts[f].right}`),
      ]),
    );
    return `## ${title} (${photos.length} photos)\n\n${overall}\n\n${byField}\n`;
  };

  const readers = table(
    [
      "reader",
      "answers",
      "no answer",
      "tokens in (median)",
      "tokens out (median)",
      "seconds (median)",
      "$ per 1,000",
    ],
    Object.keys(READERS).flatMap((name) => {
      const own = [...answers].filter(([id]) => id.startsWith(`${name}/`)).map(([, r]) => r);
      if (own.length === 0) return [];
      const read = own.filter((r) => r.answer !== null);
      const costs = own.flatMap((r) => (r.cost === null ? [] : [r.cost]));
      const mean = costs.length > 0 ? costs.reduce((a, b) => a + b, 0) / costs.length : null;
      return [
        [
          name,
          own.length,
          own.length - read.length,
          median(read.map((r) => r.tokensIn)) ?? "",
          median(read.map((r) => r.tokensOut)) ?? "",
          ((median(read.map((r) => r.ms)) ?? 0) / 1000).toFixed(1),
          mean === null ? "" : (mean / 1000).toFixed(2),
        ],
      ];
    }),
  );

  const rounds = COLUMNS.flatMap((column) => {
    const each = [1, 2, 3].flatMap((round) => {
      const outcome = judged(column, all, round);
      return outcome ? [outcome] : [];
    });
    if (each.length < 2) return [];
    const same = each[0]!.filter((j, i) => each.every((e) => e[i]!.given === j.given)).length;
    return [
      [
        column.name,
        each.map((e) => total(tally(e), "wrong")).join(" / "),
        each.map((e) => tally(e).country.wrong).join(" / "),
        `${Math.round((100 * same) / each[0]!.length)}%`,
      ],
    ];
  });

  const numbers = [
    `# Label readers side by side${input.dry ? " (DRY RUN: made-up answers)" : ""}`,
    `Candidate ${input.candidate}. The pilot photos were used to write it: what counts is the other photos.`,
    input.note,
    part("The other photos", others),
    part("The pilot", pilot),
    part("All photos", all),
    `## The readers\n\n${readers}\n`,
    rounds.length > 0
      ? `## The same question again\n\n${table(["", "wrong, by round", "wrong countries", "the same answer"], rounds)}\n`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const values = COLUMNS.flatMap((column) =>
    [pilot, others]
      .flatMap((photos) => judged(column, photos, 1) ?? [])
      .flatMap((j) =>
        j.verdict === "wrong" || j.verdict === "unjudged"
          ? [
              {
                country: j.field === "country" ? 0 : 1,
                cells: [
                  column.name,
                  j.photo,
                  j.field,
                  j.verdict + (j.flagged ? ", the app points at it" : ""),
                  j.given,
                  String(key.get(j.photo)![j.field].true.value ?? "(nothing)"),
                ],
              },
            ]
          : [],
      ),
  )
    .sort((a, b) => a.country - b.country)
    .map((v) => v.cells);
  return {
    numbers,
    full: `${numbers}\n\n## Every value that was wrong or could not be judged\n\n${table(["", "photo", "field", "", "given", "true"], values)}\n`,
  };
}
