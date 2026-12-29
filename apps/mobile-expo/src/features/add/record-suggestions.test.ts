import type { CatalogSearchHit, RecordSuggestion } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it, vi } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Locale } from "../../i18n/locale";
import type { Translate } from "./copy";

/**
 * The parts are plain functions of what they are given, so they are called here with the native pieces left as names:
 * what they show, to whom it is credited, what VoiceOver is told and what a tap does. How it looks needs a phone.
 */
const at = vi.hoisted(() => ({ locale: "en" }));
vi.mock("react-native", () => ({ View: "View" }));
vi.mock("expo-web-browser", () => ({ openBrowserAsync: vi.fn() }));
vi.mock("use-intl", () => ({ useLocale: () => at.locale }));
vi.mock("../../ui/button", () => ({ Button: "Button" }));
vi.mock("../../ui/list-row", () => ({ ListRow: "ListRow" }));
vi.mock("../../ui/text", () => ({ Text: "Text" }));
vi.mock("../../ui/theme", () => ({
  makeStyles: () => () => ({}),
  useTheme: () => ({ colors: {} }),
}));
const { RecordDiffers, RecordSuggestions, RecordUsed } = await import("./record-suggestions");

interface Node {
  type: string;
  props: Record<string, unknown>;
}
/** Every native piece of what a part shows, in order, with the parts inside it called too. */
function shown(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(shown);
  if (typeof node !== "object" || node === null) return [];
  const { type, props } = node as { type: unknown; props: Record<string, unknown> };
  if (typeof type === "function") return shown((type as (p: unknown) => unknown)(props));
  const inside = shown(props["children"]);
  return typeof type === "string" ? [{ type, props }, ...inside] : inside;
}
const words = (nodes: Node[]) =>
  nodes.filter((n) => n.type === "Text").map((n) => String(n.props["children"]));
const of = (nodes: Node[], type: string) => nodes.filter((n) => n.type === type);
const live = (nodes: Node[]) => nodes.filter((n) => n.props["accessibilityLiveRegion"]);

const translator = (locale: Locale): Translate =>
  createTranslator({
    locale,
    messages: catalog[locale],
    onError: (error: IntlError) => {
      throw error;
    },
  }) as unknown as Translate;

const hit: CatalogSearchHit = {
  kind: "record",
  wineId: null,
  recordId: "11111111-1111-4111-8111-111111111111",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  matchedAlias: null,
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
  source: "provider",
  verified: false,
  match: "prefix",
  bottles: 0,
  provider: {
    id: "src",
    name: "A source",
    license: "CC0-1.0",
    licenseUrl: "https://example.org/licence",
    attribution: "By A source",
    scope: "public",
    modified: true,
  },
  vintages: [2017],
};
const suggestion = (over: Partial<CatalogSearchHit> = {}): RecordSuggestion => ({
  hit: { ...hit, ...over },
  relation: "same",
  reasons: ["same_name"],
  vintageListed: false,
});

describe.each<Locale>(["en", "nl"])("the suggestions of an external source (%s)", (locale) => {
  const t = translator(locale);
  const inLocale = <T>(run: () => T): T => {
    at.locale = locale;
    return run();
  };

  it("are buttons, never a choice made for the person, with the source credited once", () => {
    const onUse = vi.fn();
    const other = suggestion({ recordId: "22222222-2222-4222-8222-222222222222", name: "Other" });
    const nodes = inLocale(() =>
      shown(RecordSuggestions({ records: [suggestion(), other], onUse, t })),
    );
    const rows = of(nodes, "ListRow");
    expect(rows.map((r) => r.props["title"])).toEqual([
      "Domaine Fictif · Cuvée Exemple",
      "Domaine Fictif · Other",
    ]);
    expect(rows[0]!.props["subtitle"]).toContain(t("scan.records.reason.same_name"));
    (rows[1]!.props["onPress"] as () => void)();
    expect(onUse).toHaveBeenCalledExactlyOnceWith(other.hit);
    expect(words(nodes).filter((w) => w.includes("By A source"))).toHaveLength(1);
    // nothing changed yet, so nothing is announced
    expect(live(nodes)).toEqual([]);
  });

  it("are not there without a record", () => {
    expect(inLocale(() => RecordSuggestions({ records: [], onUse: vi.fn(), t }))).toBeNull();
  });

  it("once used: said once, credited, with the way back", () => {
    const onWithout = vi.fn();
    const nodes = inLocale(() =>
      shown(RecordUsed({ hit, filled: true, onWithout, disabled: false, t })),
    );
    expect(live(nodes).map((n) => n.props["children"])).toEqual([
      t("addBottle.recordNotice", { provider: "A source" }),
    ]);
    expect(words(nodes).some((w) => w.includes("By A source"))).toBe(true);
    (of(nodes, "Button").at(-1)!.props["onPress"] as () => void)();
    expect(onWithout).toHaveBeenCalledOnce();
  });

  it("with nothing filled in: says so, and still credits the source it is compared with", () => {
    const nodes = inLocale(() =>
      shown(RecordUsed({ hit, filled: false, onWithout: vi.fn(), disabled: false, t })),
    );
    expect(words(nodes)[0]).toBe(t("bottleCheck.record.nothing", { provider: "A source" }));
    expect(words(nodes).filter((w) => w.includes("By A source"))).toHaveLength(1);
  });

  it.each([
    ["type", "white", { en: "White", nl: "Wit" }],
    ["countryCode", "FR", { en: "France", nl: "Frankrijk" }],
    ["region", "Alsace", { en: "Alsace", nl: "Alsace" }],
  ] as const)("say what differs at %s, with one tap to choose it", (field, value, said) => {
    const onTake = vi.fn();
    const nodes = inLocale(() =>
      shown(
        RecordDiffers({
          difference: { field, value },
          provider: "A source",
          onTake,
          disabled: false,
          t,
        }),
      ),
    );
    expect(words(nodes)).toEqual([
      t("bottleCheck.record.differs", { provider: "A source", value: said[locale] }),
    ]);
    // several can come at once: none of them talks over the others
    expect(live(nodes)).toEqual([]);
    const [button] = of(nodes, "Button");
    expect(button!.props["label"]).toBe(t("addBottle.placeCheck.use", { value: said[locale] }));
    (button!.props["onPress"] as () => void)();
    expect(onTake).toHaveBeenCalledOnce();
  });
});
