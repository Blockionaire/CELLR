/**
 * THE INVARIANT, OVER A GENERATED MATRIX (eighth review of #181): a question with a number of people or a word of
 * need, opening or enough never gets the cellar's totals. Every combination of head, object, verb and people is
 * built; none is left out to make it pass.
 */
export const MATRIX_HEADS = [
  "hoeveel",
  "hoeveel flessen",
  "how many",
  "how many bottles",
  "heb ik genoeg",
  "is … genoeg",
  "do I have enough",
] as const;
export const MATRIX_OBJECTS = [
  "",
  "hiervan",
  "deze wijn",
  "this one",
  "tignanello",
  "Tignanello",
  "rode",
  "red",
  "Sassicaia",
] as const;
export const MATRIX_VERBS = [
  "heb ik",
  "moet ik openen",
  "heb ik nodig",
  "should I open",
  "do I need",
  "do I have",
] as const;
export const MATRIX_TAILS = [
  "voor 6 personen",
  "for 6 people",
  "voor 6",
  "we zijn met 8",
  "",
] as const;

export interface MatrixQuestion {
  text: string;
  /** A number of people, or a word of need, opening or enough: never the cellar's totals. */
  guarded: boolean;
}

export function matrixQuestions(): MatrixQuestion[] {
  const out: MatrixQuestion[] = [];
  for (const head of MATRIX_HEADS)
    for (const object of MATRIX_OBJECTS)
      for (const verb of MATRIX_VERBS)
        for (const tail of MATRIX_TAILS) {
          const start =
            head === "is … genoeg" ? `Is ${object || "dat"} genoeg` : `${head} ${object}`;
          const text = `${start} ${verb} ${tail}`.replace(/\s+/g, " ").trim() + "?";
          const needWord = /genoeg|enough/.test(head) || /openen|open|nodig|need/.test(verb);
          out.push({
            text: text[0]!.toUpperCase() + text.slice(1),
            guarded: needWord || tail !== "",
          });
        }
  return out;
}
