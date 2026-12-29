import type { DraftFields, WineDetail, WineSummary } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Translate } from "../add/copy";
import type { CellarContext } from "./hooks";

/**
 * The producer of a wine that is there already: asked about as when adding one, and never a second wine of the same.
 * The field is called as a function, with the native pieces left as names.
 */
const cellar = vi.hoisted(() => ({ wines: [] as unknown[] }));
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useDeferredValue: (value: unknown) => value,
  useMemo: (make: () => unknown) => make(),
}));
vi.mock("@tanstack/react-query", () => ({ useQuery: () => ({ data: cellar.wines }) }));
vi.mock("../../api/catalog", () => ({ fetchWines: vi.fn() }));
vi.mock("../../ui/button", () => ({ Button: "Button" }));
vi.mock("../../ui/field", () => ({ Field: "Field" }));
vi.mock("../../ui/text", () => ({ Text: "Text" }));
vi.mock("../add/check-list", () => ({ FieldCheckNote: "FieldCheckNote" }));
const { MakerField } = await import("./maker-field");

const t = createTranslator({
  locale: "en",
  messages: catalog.en,
  onError: (error: IntlError) => {
    throw error;
  },
} as Parameters<typeof createTranslator>[0]) as unknown as Translate;

interface Node {
  type: unknown;
  props: Record<string, unknown>;
}
function shown(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(shown);
  if (typeof node !== "object" || node === null) return [];
  const { type, props } = node as Node;
  return [{ type, props }, ...shown(props["children"])];
}

const wine = {
  id: "w1",
  producer: "Riesling",
  name: "Cuvée Beta",
  type: "white",
  region: "Alsace",
  countryCode: "FR",
  appellation: null,
} as unknown as WineDetail;
const there = { ...wine, id: "w2", producer: "Domaine Alfa" } as unknown as WineSummary;
const move = vi.fn();
const change = vi.fn();

function field(producer: string, taken = false) {
  const fields = {
    producer,
    name: wine.name,
    type: wine.type,
    countryCode: "FR",
    region: "Alsace",
    appellation: "",
    grapes: "",
  } as DraftFields;
  const all = shown(
    MakerField({
      context: { runtime: {}, userId: "u", householdId: "h" } as unknown as CellarContext,
      wine,
      fields,
      onChange: change,
      taken,
      onMove: move,
      disabled: false,
      t,
    }),
  );
  const of = (type: string) => all.filter((n) => n.type === type);
  return {
    says: of("Text").map((n) => n.props["children"]),
    checks: of("FieldCheckNote").length,
    buttons: of("Button").map((n) => n.props["label"]),
    tap: () => (of("Button")[0]!.props["onPress"] as () => void)(),
  };
}

describe("the producer of a wine that is there already", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cellar.wines = [wine, there];
  });

  it("asks who made it when a grape stands there, and says nothing of what goes until it is changed", () => {
    expect(field("Riesling")).toMatchObject({ checks: 1, says: [], buttons: [] });
  });

  it("says what goes with the other producer", () => {
    const other = field("Maison Gamma");
    expect(other.checks).toBe(0);
    expect(other.says).toEqual([expect.stringContaining("The AI profile and the prices")]);
    expect(other.buttons).toEqual([]);
  });

  it("offers to move the bottles to the wine they have already, never to this one itself", () => {
    const other = field("Domaine Alfa");
    expect(other.says[0]).toBe("You have Domaine Alfa Cuvée Beta. Is it that one?");
    expect(other.buttons).toEqual(["Move the bottles there"]);
    other.tap();
    expect(move).toHaveBeenCalledExactlyOnceWith(there);
  });

  it("lets the person choose the wine when only the server knows of it", () => {
    cellar.wines = [wine];
    const other = field("Domaine Alfa", true);
    expect(other.buttons).toEqual(["Move the bottles there"]);
    other.tap();
    expect(move).toHaveBeenCalledExactlyOnceWith(null);
  });
});
