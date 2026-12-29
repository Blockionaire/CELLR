import type { NearWine, WineSummary } from "@cellr/domain";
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

describe("a new wine that looks like one of theirs", () => {
  it("is named, with how many there are, and taken with one tap", () => {
    const onPick = vi.fn();
    const near: NearWine[] = [{ wine, reasons: [] }];
    const body = t("mobile.add.nearTyped");
    const parts = shown(NearWines({ near, body, bottles: new Map([["w1", 3]]), onPick, t }));
    const [option] = parts.filter((n) => n.type === "WineOption");
    // typed by hand: there is no label to speak of
    expect(parts.map((n) => n.props["children"])).toContain(body);
    expect(body).not.toContain("label");
    expect(option!.props["title"]).toBe("Domaine Fictif · Cuvée Exemple");
    expect(option!.props["detail"]).toContain(t("addBottle.inCellar", { count: 3 }));
    (option!.props["onPress"] as () => void)();
    expect(onPick).toHaveBeenCalledExactlyOnceWith(wine);
  });

  it("says nothing without one", () => {
    expect(NearWines({ near: [], body: "", bottles: new Map(), onPick: vi.fn(), t })).toBeNull();
  });
});
