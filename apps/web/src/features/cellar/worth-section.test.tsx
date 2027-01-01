import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WineType } from "@cellr/domain";
import { livePage } from "@/test/pressing";
import { ToastProvider } from "@/ui/toast";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { WorthSection } from "./wine-insight";

vi.mock("react", async (real) => (await import("@/test/pressing")).keepingState(await real()));
vi.mock("@/ui/button", async (real) =>
  (await import("@/test/pressing")).pressableButton(await real()),
);
const lookUp = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("@/features/insights/hooks", async (original) => ({
  ...(await original<object>()),
  useInsight: () => ({
    data: {
      ready: true,
      valuationsReady: true,
      nextValuationAt: null,
      valuation: null,
      insight: null,
      priceMiss: null,
      myValueCents: null,
      currency: "EUR",
      valueHistory: [],
    },
    refetch: () => Promise.resolve({ data: undefined }),
  }),
  useSaveMyValue: () => ({ isPending: false }),
  useValuate: () => ({ isPending: false, mutateAsync: lookUp }),
}));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<object>()),
  useQuery: () => ({ data: undefined }),
}));

/** Before a price is looked up: what is missing is said first, once, and it can be looked up all the same. */
const fill = { year: vi.fn(), maker: vi.fn() };
let wines = 0;
const page = (
  producer: string,
  type: WineType,
  year: number | null,
  {
    locale = "en",
    bottles = true,
    vintageId = `v${++wines}`,
    correct = false,
  }: { locale?: "en" | "nl"; bottles?: boolean; vintageId?: string; correct?: boolean } = {},
) =>
  livePage(
    (node: ReactNode) =>
      renderToStaticMarkup(
        <NextIntlClientProvider
          locale={locale}
          messages={locale === "en" ? en : nl}
          timeZone="Europe/Amsterdam"
          onError={(error) => {
            throw error;
          }}
        >
          <ToastProvider>{node}</ToastProvider>
        </NextIntlClientProvider>,
      ),
    () =>
      WorthSection({
        vintageId,
        currency: "EUR",
        wine: { producer, type },
        year,
        onFill: { ...fill, year: bottles ? fill.year : null, correct },
      }),
  );

describe("looking up a price", () => {
  beforeEach(() => vi.clearAllMocks());

  it("goes ahead at once when nothing is missing", async () => {
    const worth = page("Trimbach", "white", 2017);
    await worth.press("Look up the value");
    expect(lookUp).toHaveBeenCalledOnce();
    expect(worth.text()).not.toContain("Look it up anyway");
  });

  it("first says that there is no vintage, and offers to fill it in", async () => {
    const worth = page("Trimbach", "white", null);
    expect(worth.text()).not.toContain("no vintage");
    await worth.press("Look up the value");
    expect(lookUp).not.toHaveBeenCalled();
    expect(worth.text()).toContain("This wine has no vintage");
    expect(worth.text()).not.toContain("Choose the right wine");
    await worth.press("Fill in the vintage");
    expect(fill.year).toHaveBeenCalledOnce();
    await worth.press("Look it up anyway");
    expect(lookUp).toHaveBeenCalledOnce();
  });

  it("first says that the producer is a grape, and offers the right wine", async () => {
    const worth = page("Gewurztraminer", "white", 2019);
    await worth.press("Look up the value");
    expect(lookUp).not.toHaveBeenCalled();
    expect(worth.text()).toContain(
      "“Gewurztraminer” is a grape. Who made the wine? If that isn't the maker,",
    );
    expect(worth.text()).not.toContain("Fill in the vintage");
    await worth.press("Choose the right wine");
    expect(fill.maker).toHaveBeenCalledOnce();
  });

  it("offers to correct the producer where that can be done", async () => {
    const worth = page("Gewurztraminer", "white", 2019, { correct: true });
    await worth.press("Look up the value");
    expect(worth.text()).toContain("the price found may be for another wine.");
    expect(worth.text()).not.toContain("move the bottles there");
    await worth.press("Correct the producer");
    expect(fill.maker).toHaveBeenCalledOnce();
  });

  it("asks no vintage of a sparkling wine, nor to fill one in without a bottle", async () => {
    await page("Bollinger", "sparkling", null).press("Look up the value");
    expect(lookUp).toHaveBeenCalledOnce();
    const none = page("Trimbach", "white", null, { bottles: false });
    await none.press("Look up the value");
    expect(none.text()).toContain("This wine has no vintage");
    expect(none.text()).not.toContain("Fill in the vintage");
  });

  it("goes on from the same button to what puts it right, and not past what it said while Enter is held", async () => {
    const worth = page("Riesling", "white", null);
    await worth.press("Look up the value");
    const at = ["Look it up anyway", "Choose the right wine", "Fill in the vintage"].map((words) =>
      worth.text().indexOf(words),
    );
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at).not.toContain(-1);
    await worth.holdEnter("Look it up anyway");
    expect(lookUp).not.toHaveBeenCalled();
    await worth.press("Look it up anyway");
    expect(lookUp).toHaveBeenCalledOnce();
  });

  it("says it once of a wine that has no vintage: looked up anyway, it is not asked again", async () => {
    const asked = page("Trimbach", "white", null, { vintageId: "nv" });
    await asked.press("Look up the value");
    await asked.press("Look it up anyway");
    const later = page("Trimbach", "white", null, { vintageId: "nv" });
    await later.press("Look up the value");
    expect(lookUp).toHaveBeenCalledTimes(2);
    expect(later.text()).not.toContain("no vintage");
    // something else is missing of it now, or it is another wine: said as before
    await page("Riesling", "white", null, { vintageId: "nv" }).press("Look up the value");
    await page("Trimbach", "white", null).press("Look up the value");
    expect(lookUp).toHaveBeenCalledTimes(2);
  });

  it("in Dutch too", async () => {
    const worth = page("Riesling", "white", null, { locale: "nl" });
    await worth.press("Zoek de waarde op");
    expect(worth.text()).toContain("“Riesling” is een druif");
    expect(worth.text()).toContain("Deze wijn heeft geen jaargang");
    await worth.press("Toch opzoeken");
    expect(lookUp).toHaveBeenCalledOnce();
  });
});
