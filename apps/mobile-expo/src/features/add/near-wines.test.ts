import { wineYearsOf, type NearWine, type WineSummary } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { describe, expect, it, vi } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { Translate } from "./copy";

vi.mock("react-native", () => ({ View: "View" }));
vi.mock("use-intl", () => ({ useLocale: () => "en" }));
vi.mock("../../ui/text", () => ({ Text: "Text" }));
vi.mock("../../ui/theme", () => ({ makeStyles: () => () => ({}) }));
vi.mock("./fields", () => ({ WineOption: "WineOption" }));
const { NearWines } = await import("./near-wines");

const t = createTranslator({
  locale: "en",
  messages: catalog.en,
  onError: (error: IntlError) => {
    throw error;
  },
}) as unknown as Translate;
const wine: WineSummary = {
  id: "w1",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  type: "white",
  countryCode: "FR",
  region: "Alsace",
};
interface Node {
  type: unknown;
  props: Record<string, unknown>;
}
const shown = (node: unknown): Node[] =>
  Array.isArray(node)
    ? node.flatMap(shown)
    : typeof node === "object" && node !== null
      ? [node as Node, ...shown((node as Node).props["children"])]
      : [];

const yearsOf = (...of: [string, number | null, number][]) =>
  wineYearsOf(of.map(([wineId, year, count]) => ({ wineId, year, count })));

describe("a new wine that looks like one of theirs", () => {
  it("is named, with how many of this year there are, and taken with one tap", () => {
    const onPick = vi.fn();
    const near: NearWine[] = [{ wine, reasons: [] }];
    const body = t("mobile.add.nearTyped");
    const beside = { years: yearsOf(["w1", 2016, 3]), year: 2016 };
    const parts = shown(NearWines({ near, body, beside, onPick, t }));
    const [option] = parts.filter((n) => n.type === "WineOption");
    // typed by hand: there is no label to speak of
    expect(parts.map((n) => n.props["children"])).toContain(body);
    expect(body).not.toContain("label");
    expect(option!.props["title"]).toBe("Domaine Fictif · Cuvée Exemple");
    expect(option!.props["detail"]).toContain("You have this wine from 2016: 3 bottles.");
    (option!.props["onPress"] as () => void)();
    expect(onPick).toHaveBeenCalledExactlyOnceWith(wine);
  });

  it("of another year says which years are there, never that this one is; this very year comes first", () => {
    const other = { ...wine, id: "w2", type: "red" as const };
    const near: NearWine[] = [
      { wine, reasons: [] },
      { wine: other, reasons: [] },
    ];
    const years = yearsOf(["w1", 2016, 2], ["w2", 2019, 1]);
    const details = (year: number | undefined) =>
      shown(NearWines({ near, body: "", beside: { years, year }, onPick: vi.fn(), t }))
        .filter((n) => n.type === "WineOption")
        .map((n) => String(n.props["detail"]));
    const [first, second] = details(2019);
    expect(first).toContain("You have this wine from 2019: 1 bottle.");
    expect(second).toContain("You have this wine, from 2016.");
    expect(second).toContain("This bottle is from 2019: that year is added beside it.");
    // no year read yet: only which years there are, in the order they were suggested
    expect(details(undefined)[0]).toMatch(/You have this wine, from 2016\.$/);
  });

  it("without a vintage is said in words, never as a year called NV", () => {
    const near: NearWine[] = [{ wine, reasons: [] }];
    const years = yearsOf(["w1", 2016, 2], ["w1", null, 1]);
    const detail = (year: number | null) =>
      shown(NearWines({ near, body: "", beside: { years, year }, onPick: vi.fn(), t }))
        .filter((n) => n.type === "WineOption")
        .map((n) => String(n.props["detail"]))[0];
    expect(detail(2019)).toContain("You have this wine, from 2016 and without a vintage. This");
    expect(detail(null)).toContain("You have this wine without a vintage: 1 bottle.");
  });

  it("under a producer written otherwise is asked about, with why, never said to be theirs", () => {
    const near: NearWine[] = [{ wine, reasons: ["maker_written"] }];
    const beside = { years: yearsOf(["w1", 2016, 2]), year: 2016 };
    const [option] = shown(NearWines({ near, body: "", beside, onPick: vi.fn(), t })).filter(
      (n) => n.type === "WineOption",
    );
    expect(option!.props["detail"]).toContain(
      "This one is in your cellar, from 2016. Is it the same wine?\nThe producer is written differently here",
    );
    expect(option!.props["detail"]).not.toContain("You have this wine");
  });

  it("says nothing without one", () => {
    const beside = { years: yearsOf(), year: 2016 };
    expect(NearWines({ near: [], body: "", beside, onPick: vi.fn(), t })).toBeNull();
  });
});
