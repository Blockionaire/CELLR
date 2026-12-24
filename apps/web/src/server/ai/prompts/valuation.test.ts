import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";
import { VALUATION_VERSION, valuationRequest, type ValuationFacts } from "./valuation";

vi.mock("server-only", () => ({}));

const ROOT = join(import.meta.dirname, "../../../../../..");

/**
 * The code of these functions and values, with everything of the same file that they use, without comments, types and
 * layout: a new comment or a reformatted line changes nothing here, another rule or number does.
 */
function codeOf(path: string, names: string[]): string {
  const file = ts.createSourceFile(
    path,
    readFileSync(join(ROOT, path), "utf8"),
    ts.ScriptTarget.Latest,
  );
  const printer = ts.createPrinter({ removeComments: true });
  const declared = new Map<string, ts.Node>();
  for (const node of file.statements) {
    if (ts.isFunctionDeclaration(node) && node.name) declared.set(node.name.text, node);
    if (ts.isVariableStatement(node))
      for (const { name } of node.declarationList.declarations)
        if (ts.isIdentifier(name)) declared.set(name.text, node);
  }
  const used = new Set<string>();
  const include = (name: string) => {
    const node = declared.get(name);
    if (!node || used.has(name)) return;
    used.add(name);
    const walk = (n: ts.Node): void => {
      if (ts.isIdentifier(n)) include(n.text);
      ts.forEachChild(n, walk);
    };
    walk(node);
  };
  for (const name of names) {
    if (!declared.has(name))
      throw new Error(`${path} has no ${name} any more: name what replaced it`);
    include(name);
  }
  return [...used]
    .sort()
    .map((name) => printer.printNode(ts.EmitHint.Unspecified, declared.get(name)!, file))
    .join("\n")
    .replace(/\s+/g, "")
    .replace(/,([)\]}])/g, "$1");
}

const facts: ValuationFacts = {
  producer: "Margaux",
  wine: "Pavillon",
  year: 2015,
  region: "Bordeaux",
  country: "FR",
  currency: "EUR",
  language: "English",
};

/** What decides whether a look-up finds a price: the question with its limits, and the check of the answer. */
const fingerprint = () =>
  createHash("sha256")
    .update(
      JSON.stringify([
        // whole requests: prompt, schema, limits, market and how the wine is described
        valuationRequest(facts),
        valuationRequest({ ...facts, language: "Dutch" }),
        valuationRequest({ ...facts, currency: "USD", year: null, region: null, country: null }),
        codeOf("packages/domain/src/insights.ts", ["RawValuationSchema", "checkValuation"]),
        // which pages count as reported by the search
        codeOf("apps/web/src/server/ai/openai.ts", ["isSearch", "reportedPages"]),
      ]).replaceAll("\\r\\n", "\\n"),
    )
    .digest("hex")
    .slice(0, 16);

describe("the version of the price look-up", () => {
  /**
   * RED? The question, its limits or the check changed. When that can find a price where there was none, raise
   * VALUATION_VERSION and write the new pair here: every wait after "no price found" then ends, and those wines may be
   * paid for again. When it can find nothing more (a rename, a stricter rule), only write the new fingerprint.
   */
  it("goes up with a change of the prompt, the limits or the check", () => {
    expect({ [VALUATION_VERSION]: fingerprint() }).toEqual({
      "wine_valuation@v4": "77e7ba3f635d99d1",
    });
  });

  it("the fingerprint sees a rule and not a comment", () => {
    const code = codeOf("packages/domain/src/insights.ts", [
      "RawValuationSchema",
      "checkValuation",
    ]);
    for (const part of ["SIZE_UNSTATED_SPREAD=0.8", "SALES_TAX_LATER", "constPRICE_KINDS="])
      expect(code).toContain(part);
    expect(code).not.toMatch(/\/\*|\/\//);
  });
});
