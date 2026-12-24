/**
 * The rolling number's model, apart from the drawing so it runs under Node (ui/rolling-number.tsx draws it, the web's
 * `RollingNumber`): a written number is cut into its characters, each digit a column that rolls and everything else
 * (a currency sign, a thousands point, a space) a plain character.
 */

export type RollingPart =
  { kind: "digit"; key: string; digit: number } | { kind: "text"; key: string; text: string };

/**
 * The parts of `text`, keyed from the right: the ones stay the ones (and roll) when the number grows a digit, as on
 * the web. Only 0–9 roll; any other character, whatever the language writes, stands still.
 */
export function rollingParts(text: string): RollingPart[] {
  const chars = [...text];
  return chars.map((ch, i) => {
    const place = chars.length - i;
    return /^[0-9]$/.test(ch)
      ? { kind: "digit", key: `d${place}`, digit: Number(ch) }
      : { kind: "text", key: `t${place}${ch}`, text: ch };
  });
}

/** How far a column of the ten digits moves up to show `digit`, one line `line` points high. */
export const rollOffset = (digit: number, line: number): number => -digit * line;
