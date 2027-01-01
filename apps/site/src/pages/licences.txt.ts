import { readFileSync } from "node:fs";

const PARTS = {
  "Geist (font)": "@fontsource-variable/geist",
  "Instrument Serif (font)": "@fontsource/instrument-serif",
};

/** The notices that must travel with the fonts. */
export function GET() {
  const text = Object.entries(PARTS).map(
    ([name, from]) =>
      `${name}\n${"=".repeat(name.length)}\n\n${readFileSync(`node_modules/${from}/LICENSE`, "utf8")}`,
  );
  return new Response(text.join("\n\n"));
}
