import type { VintageInsightView, WineType } from "@cellr/domain";
import { createTranslator, type IntlError } from "use-intl/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { catalog } from "../../i18n/catalog";
import type { CellarContext } from "./hooks";

/**
 * Before a price is looked up: what is missing is said first, once, and it can be looked up all the same. The section
 * is called as a function, with the native pieces left as names and its state kept here between two drawings.
 */
const kept = vi.hoisted(() => ({ state: [] as unknown[], at: 0 }));
const ask = vi.hoisted(() => ({ ask: vi.fn(), busy: false }));
vi.mock("react", async (original) => ({
  ...(await original<object>()),
  useState: (start: unknown) => {
    const at = kept.at++;
    if (at === kept.state.length) kept.state.push(typeof start === "function" ? start() : start);
    return [kept.state[at], (next: unknown) => void (kept.state[at] = next)];
  },
}));
const words = (namespace?: string) =>
  createTranslator({
    locale: "en",
    messages: catalog.en,
    ...(namespace ? { namespace } : {}),
    onError: (error: IntlError) => {
      throw error;
    },
  } as Parameters<typeof createTranslator>[0]) as unknown as (key: string, v?: object) => string;
vi.mock("react-native", () => ({ View: "View", Pressable: "Pressable" }));
vi.mock("use-intl", () => ({
  useLocale: () => "en",
  useTranslations: (namespace?: string) => words(namespace),
}));
vi.mock("../../ui/announce", () => ({ useAnnounceSettled: () => undefined }));
vi.mock("../../ui/button", () => ({ Button: "Button" }));
vi.mock("../../ui/card", () => ({ Card: "Card" }));
vi.mock("../../ui/field", () => ({ Field: "Field" }));
vi.mock("../../ui/icon", () => ({ Icon: "Icon" }));
vi.mock("../../ui/section", () => ({ Section: "Section" }));
vi.mock("../../ui/sheet", () => ({ Sheet: "Sheet" }));
vi.mock("../../ui/states", () => ({ Notice: "Notice" }));
vi.mock("../../ui/text", () => ({ Text: "Text", Eyebrow: "Eyebrow" }));
vi.mock("../../ui/theme", () => ({ makeStyles: () => () => ({}) }));
vi.mock("../../ui/tokens", () => ({ MIN_TOUCH: 44, radii: {}, space: {} }));
vi.mock("../../ui/until-fetched", () => ({ UntilFetched: "UntilFetched" }));
vi.mock("../places/hooks", () => ({ useText: () => words() }));
vi.mock("./ai-ask", () => ({
  AskOutcome: "AskOutcome",
  SourceLinks: "SourceLinks",
  useInsightAsk: () => ask,
}));
vi.mock("./hooks", () => ({ useWrite: () => ({}) }));
vi.mock("./parts", () => ({ useErrorText: () => String }));
const { PriceMissingNote, WorthSection } = await import("./worth-section");

interface Node {
  type: unknown;
  props: Record<string, unknown>;
}
/** Every piece the section shows, in order, with what is missing drawn too. */
function shown(node: unknown): Node[] {
  if (Array.isArray(node)) return node.flatMap(shown);
  if (typeof node !== "object" || node === null) return [];
  const { type, props } = node as Node;
  if (type === PriceMissingNote) return shown((type as (p: unknown) => unknown)(props));
  return [{ type, props }, ...shown(props["children"])];
}

const fill = { year: vi.fn(), maker: vi.fn() };
let wines = 0;
function page(
  producer: string,
  type: WineType,
  year: number | null,
  {
    bottles = true,
    vintageId = `v${++wines}`,
    correct = false,
  }: { bottles?: boolean; vintageId?: string; correct?: boolean } = {},
) {
  kept.state = [];
  const draw = () => {
    kept.at = 0;
    return shown(
      WorthSection({
        context: {} as CellarContext,
        vintageId,
        title: "",
        view: {
          ready: true,
          valuationsReady: true,
          nextValuationAt: null,
          valuation: null,
          insight: null,
          priceMiss: null,
          myValueCents: null,
          currency: "EUR",
          valueHistory: [],
        } as unknown as VintageInsightView,
        fetching: false,
        averageCents: null,
        wine: { producer, type },
        year,
        onFill: { ...fill, year: bottles ? fill.year : null, correct },
        onSaid: () => undefined,
      }),
    );
  };
  const buttons = () => draw().filter((n) => n.type === "Button");
  return {
    labels: () => buttons().map((b) => b.props["label"]),
    says: () =>
      draw()
        .filter((n) => n.type === "Notice")
        .map((n) => n.props["message"]),
    tap: (label: string) => {
      const button = buttons().find((b) => b.props["label"] === label);
      expect(button?.props["needsConnection"], label).toBe(true);
      (button!.props["onPress"] as () => void)();
    },
  };
}

describe("looking up a price", () => {
  beforeEach(() => vi.clearAllMocks());

  it("goes ahead at once when nothing is missing, also for a sparkling wine without a vintage", () => {
    page("Trimbach", "white", 2017).tap("Look up the value");
    page("Bollinger", "sparkling", null).tap("Look up the value");
    expect(ask.ask).toHaveBeenCalledTimes(2);
  });

  it("first says that there is no vintage, and offers to fill it in", () => {
    const worth = page("Trimbach", "white", null);
    expect(worth.says()).toEqual([]);
    worth.tap("Look up the value");
    expect(ask.ask).not.toHaveBeenCalled();
    expect(worth.says()).toEqual([expect.stringContaining("This wine has no vintage")]);
    expect(worth.labels()).toEqual(["Fill in the vintage", "Look it up anyway"]);
    worth.tap("Fill in the vintage");
    expect(fill.year).toHaveBeenCalledOnce();
    worth.tap("Look it up anyway");
    expect(ask.ask).toHaveBeenCalledOnce();
  });

  it("first says that the producer is a grape, and offers the right wine", () => {
    const worth = page("Gewurztraminer", "white", 2019);
    worth.tap("Look up the value");
    expect(ask.ask).not.toHaveBeenCalled();
    expect(worth.says()).toEqual([
      expect.stringContaining(
        "“Gewurztraminer” is a grape. Who made the wine? If that isn't the maker,",
      ),
    ]);
    worth.tap("Choose the right wine");
    expect(fill.maker).toHaveBeenCalledOnce();
  });

  it("offers to correct the producer where that can be done", () => {
    const worth = page("Gewurztraminer", "white", 2019, { correct: true });
    worth.tap("Look up the value");
    expect(worth.says()).toEqual([
      expect.stringContaining("If that isn't the maker, the price found may be for another wine."),
    ]);
    worth.tap("Correct the producer");
    expect(fill.maker).toHaveBeenCalledOnce();
  });

  it("says it once of a wine that has no vintage: looked up anyway, it is not asked again", () => {
    const asked = page("Trimbach", "white", null, { vintageId: "nv" });
    asked.tap("Look up the value");
    asked.tap("Look it up anyway");
    const later = page("Trimbach", "white", null, { vintageId: "nv" });
    later.tap("Look up the value");
    expect(ask.ask).toHaveBeenCalledTimes(2);
    expect(later.says()).toEqual([]);
    page("Trimbach", "white", null).tap("Look up the value");
    expect(ask.ask).toHaveBeenCalledTimes(2);
  });

  it("says both in one notice, and offers no vintage without a bottle to give it to", () => {
    const worth = page("Riesling", "white", null, { bottles: false });
    worth.tap("Look up the value");
    expect(worth.says()).toHaveLength(1);
    expect(worth.labels()).toEqual(["Choose the right wine", "Look it up anyway"]);
  });
});
