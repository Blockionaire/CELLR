import { checkFields, checkListOf, type CheckedFields, type CheckInput } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it, vi } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import type { Translate } from "./copy";

/** What the check list and a field's note say and do, with the native parts read off the element tree. */
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useState: (start: unknown) => [typeof start === "function" ? (start as () => unknown)() : start],
}));
vi.mock("react-native", () => ({ View: "View", Pressable: "Pressable" }));
vi.mock("use-intl", () => ({ useLocale: () => "en" }));
vi.mock("../../ui/announce", () => ({ useAnnounceSettled: () => undefined }));
vi.mock("../../ui/button", () => ({ Button: "Button" }));
vi.mock("../../ui/card", () => ({ Card: "Card" }));
vi.mock("../../ui/icon", () => ({ Icon: "Icon" }));
vi.mock("../../ui/text", () => ({ Text: "Text", Eyebrow: "Text" }));
vi.mock("../../ui/theme", () => ({ makeStyles: () => () => ({}) }));
const { CheckList, FieldCheckNote, fieldCheckText } = await import("./check-list");

interface Node {
  type: string;
  props: Record<string, unknown>;
}
function shown(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(shown);
  if (typeof node !== "object" || node === null) return [];
  const { type, props } = node as { type: unknown; props: Record<string, unknown> };
  if (typeof type === "function") return shown((type as (p: unknown) => unknown)(props));
  const inside = shown(props["children"]);
  return typeof type === "string" ? [{ type, props }, ...inside] : inside;
}

const translator = (locale: Locale): Translate =>
  createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  }) as unknown as Translate;
const t = translator("en");

const NOW = new Date("2026-12-29T12:00:00Z");
const wine = (over: Partial<CheckedFields> = {}): CheckedFields => ({
  producer: "Trimbach",
  name: "Réserve",
  type: "white",
  countryCode: "FR",
  region: "Alsace",
  appellation: "",
  grapes: "Riesling",
  ...over,
});
const list = (over: Partial<CheckInput> = {}, onGo = vi.fn(), disabled = false) => {
  const input: CheckInput = {
    fields: wine(),
    label: "read",
    year: 2017,
    inCellar: { kind: "new" },
    ...over,
  };
  const lines = checkListOf(input, NOW);
  return shown(CheckList({ lines, fields: input.fields, onGo, t, disabled }));
};
const labels = (nodes: Node[]) =>
  nodes.map((n) => n.props["accessibilityLabel"]).filter((l) => l !== undefined);

describe("the check list", () => {
  it("says of each check what came out of it, also to VoiceOver", () => {
    const nodes = list();
    expect(labels(nodes)).toEqual([
      "Label read, fine",
      "Producer and name filled in, fine",
      "Country and region belong together, fine",
      "Grape known, fine",
      "2017 can be right, fine",
      "Not in your cellar yet, fine",
    ]);
    expect(nodes.filter((n) => n.type === "Pressable")).toEqual([]);
    expect(nodes.some((n) => n.props["children"] === "Nothing stands out.")).toBe(true);
  });

  it("leads from a line that asks for a look to its field, and nowhere while saving", () => {
    const onGo = vi.fn();
    const look = { fields: wine({ producer: "Riesling", countryCode: "IT" }), year: undefined };
    const rows = list(look, onGo).filter((n) => n.type === "Pressable");
    expect(labels(rows)).toEqual([
      "“Riesling” is a grape. Who made the wine?, please check",
      "Alsace is in France. Please check the country., please check",
      "Fill in the vintage, or choose NV, please check",
    ]);
    for (const row of rows) (row.props["onPress"] as () => void)();
    expect(onGo.mock.calls).toEqual([["producer"], ["countryCode"], ["year"]]);
    expect(list(look, onGo, true).filter((n) => n.type === "Pressable")).toEqual([]);
  });

  it("puts the kind right on its own line, as the form has no field to lead to", () => {
    const fields = wine({ type: "red" });
    const lines = checkListOf({ fields, label: null, year: 2017, inCellar: null }, NOW);
    const onFix = vi.fn();
    const nodes = shown(CheckList({ lines, fields, onGo: vi.fn(), onFix, t }));
    expect(nodes.filter((n) => n.type === "Pressable")).toEqual([]);
    const button = nodes.find((n) => n.type === "Button")!;
    expect(button.props["label"]).toBe("Choose White");
    (button.props["onPress"] as () => void)();
    expect(onFix).toHaveBeenCalledWith({ type: "white" });
    // by hand the fields are a step back: there the line leads to them
    const back = shown(CheckList({ lines, fields, onGo: vi.fn(), t }));
    expect(back.filter((n) => n.type === "Pressable")).toHaveLength(1);
  });

  it("changes nothing of a wine that is locked, by its lines or its fixes, and still leads to the vintage", () => {
    const fields = wine({ type: "red", countryCode: "IT" });
    const lines = checkListOf({ fields, label: null, year: undefined, inCellar: null }, NOW);
    const onGo = vi.fn();
    const nodes = shown(CheckList({ lines, fields, onGo, onFix: vi.fn(), t, wineDisabled: true }));
    expect(nodes.find((n) => n.type === "Button")!.props["disabled"]).toBe(true);
    const rows = nodes.filter((n) => n.type === "Pressable");
    for (const row of rows) (row.props["onPress"] as () => void)();
    expect(onGo.mock.calls).toEqual([["year"]]);
  });

  it("lets a label that was hard to read be said to be checked", () => {
    const fields = wine();
    const lines = checkListOf({ fields, label: "hard", year: 2017, inCellar: null }, NOW);
    const onSeen = vi.fn();
    const button = shown(CheckList({ lines, fields, onGo: vi.fn(), onSeen, t })).find(
      (n) => n.type === "Button",
    )!;
    expect(button.props["label"]).toBe("I checked it");
    (button.props["onPress"] as () => void)();
    expect(onSeen).toHaveBeenCalledOnce();
    expect(list().some((n) => n.type === "Button")).toBe(false);
  });

  it("does not tick a grape or a region it does not know", () => {
    const said = labels(list({ fields: wine({ region: "Clos Inconnu", grapes: "Pugnitello" }) }));
    expect(said[2]).toBe("We don't know this region, so it is not checked, not checked");
    expect(said[3]).toMatch(/^We don't know Pugnitello yet, .*, not checked$/);
  });
});

describe("what stands under a field", () => {
  const note = (fields: CheckedFields, onChange = vi.fn()) => {
    const [check] = checkFields(fields, NOW);
    return shown(FieldCheckNote({ check: check!, fields, onChange, t }));
  };

  it("puts it right in one tap", () => {
    const onChange = vi.fn();
    const button = (nodes: Node[]) => nodes.find((n) => n.type === "Button")!;
    const grape = button(note(wine({ producer: "Gewurztraminer", grapes: "" }), onChange));
    expect(grape.props["label"]).toBe("Put it under Grapes");
    (grape.props["onPress"] as () => void)();
    expect(onChange).toHaveBeenLastCalledWith({ producer: "", grapes: "Gewurztraminer" });
    const slip = button(note(wine({ grapes: "Reisling" }), onChange));
    expect(slip.props["label"]).toBe("Choose Riesling");
    (slip.props["onPress"] as () => void)();
    expect(onChange).toHaveBeenLastCalledWith({ grapes: "Riesling" });
  });

  it("has a sentence for every check, in both languages", () => {
    const all = [
      wine({ producer: "Riesling" }),
      wine({ producer: "Chablis" }),
      wine({ producer: "Vin Rouge" }),
      wine({ countryCode: "IT", region: "Piedmont", appellation: "Barolo", grapes: "" }),
      wine({ type: "red" }),
      wine({ countryCode: "IT" }),
      wine({ grapes: "Reisling" }),
      wine({ year: 2030 }),
      wine({ year: 1850 }),
    ];
    for (const locale of ["en", "nl"] as const)
      for (const fields of all)
        for (const check of checkFields(fields, NOW))
          expect(fieldCheckText(check, fields, locale, translator(locale))).not.toMatch(/[{}]/);
    expect(all.map((fields) => checkFields(fields, NOW).length)).toEqual(all.map(() => 1));
  });
});
