import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogSearchHit, CellarItem, ScanResult, WineSummary } from "@cellr/domain";
import { cellarKey } from "@/features/cellar/hooks";
import { livePage } from "@/test/pressing";
import { ToastProvider } from "@/ui/toast";
import en from "../../../messages/en.json";
import { ScanReview } from "./scan-review";

vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));
vi.mock("react", async (real) => (await import("@/test/pressing")).keepingState(await real()));
vi.mock("@/ui/button", async (real) =>
  (await import("@/test/pressing")).pressableButton(await real()),
);
vi.mock("@/ui/field", async (real) => (await import("@/test/pressing")).typableField(await real()));

const goOn = vi.hoisted(() => ({ goOnFrom: vi.fn(), goOnTo: vi.fn() }));
vi.mock("@/features/cellar/go-on", () => goOn);

/** A record of an external source in the review of a scan, as a person uses it: tapped, changed, and left again. */
let cellar: Pick<CellarItem, "wineId" | "year" | "count">[] = [];
const client = () => {
  const made = new QueryClient();
  made.setQueryData(cellarKey, { items: cellar });
  return made;
};
const draw = (node: ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={client()}>
      <NextIntlClientProvider
        locale="en"
        messages={en}
        timeZone="Europe/Amsterdam"
        onError={(error) => {
          throw error;
        }}
      >
        <ToastProvider>{node}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );

const hit: CatalogSearchHit = {
  kind: "record",
  wineId: null,
  recordId: "11111111-1111-4111-8111-111111111111",
  producer: "Domaine Fictif",
  name: "Cuvée Exemple",
  matchedAlias: null,
  type: "white",
  countryCode: "FR",
  region: "Alsace",
  source: "provider",
  verified: false,
  match: "prefix",
  bottles: 0,
  provider: {
    id: "src",
    name: "Fixture Wines",
    license: "CC0-1.0",
    licenseUrl: "https://example.org/licence",
    attribution: "By Fixture Wines",
    scope: "public",
    modified: true,
  },
  vintages: [],
};

const page = (
  facts: Partial<NonNullable<ScanResult["facts"]>> = {},
  { wines = [], over = {} }: { wines?: WineSummary[]; over?: Partial<ScanResult> } = {},
) => {
  const result = {
    outcome: "new",
    image: { id: "i", url: "/x.jpg", thumbUrl: "/x.jpg", width: 10, height: 10 },
    facts: {
      producer: null,
      name: "Exemple",
      type: "white",
      countryCode: "FR",
      region: null,
      appellation: null,
      year: 2019,
      nonVintage: false,
      grapes: [],
      abv: null,
      volumeMl: null,
      confidence: { producer: "high", name: "high", year: "high" },
      ...facts,
    },
    matches: [],
    resolution: { reasons: {}, records: [{ hit, reasons: ["same_name"] }] },
    ...over,
  } as unknown as ScanResult;
  return livePage(draw, () =>
    ScanReview({
      result,
      wines,
      catalogSearch: false,
      currency: "EUR",
      mode: "single",
      inBatch: false,
      preferredPlaceId: null,
      spot: null,
      onSpotChange: () => undefined,
      onDone: () => undefined,
      onWished: () => undefined,
      onAgain: () => undefined,
      photoInvite: false,
      onInviteStep: () => undefined,
    }),
  );
};
const USE = "Use these details";
const WITHOUT = "Go on without Fixture Wines";
const CREDIT = "By Fixture Wines";

beforeEach(() => {
  vi.clearAllMocks();
  cellar = [];
});

describe("a wine they have, of another year", () => {
  const barolo = (id: string, type: WineSummary["type"] = "red"): WineSummary => ({
    id,
    producer: "Cantina Fittizia",
    name: "Barolo",
    type,
    countryCode: "IT",
    region: "Piemonte",
  });
  const read = (
    wines: WineSummary[],
    outcome: "found" | "choose",
    label: Partial<NonNullable<ScanResult["facts"]>> = {},
  ) =>
    page(
      { producer: "Cantina Fittizia", name: "Barolo", type: "red", countryCode: "IT", ...label },
      { wines, over: { outcome, matches: wines.map((wine) => ({ wine, score: 1 })) } },
    );
  const haves = (html: string) =>
    [...html.matchAll(/data-testid="scan-have">([^<]*)</g)].map((m) => m[1]);

  it("is said with the years that are there, and that this year is added", () => {
    cellar = [{ wineId: "w1", year: 2016, count: 2 }];
    expect(haves(read([barolo("w1")], "found").html())).toEqual([
      "You have this wine, from 2016. This bottle is from 2019: that year is added beside it.",
    ]);
  });

  it("without a vintage is said in words, on either side", () => {
    cellar = [
      { wineId: "w1", year: 2016, count: 2 },
      { wineId: "w1", year: null, count: 1 },
    ];
    expect(haves(read([barolo("w1")], "found").html())).toEqual([
      "You have this wine, from 2016 and without a vintage. This bottle is from 2019: that year is added beside it.",
    ]);
    const none = { year: null, nonVintage: true };
    expect(haves(read([barolo("w1")], "found", none).html())).toEqual([
      "You have this wine without a vintage: 1 bottle.",
    ]);
    cellar = [{ wineId: "w1", year: 2016, count: 2 }];
    expect(haves(read([barolo("w1")], "found", none).html())).toEqual([
      "You have this wine, from 2016. This bottle has no vintage: it is added beside it.",
    ]);
  });

  it("under a producer written longer: asked, with why, never that they have it", () => {
    cellar = [{ wineId: "w1", year: 2019, count: 2 }];
    const theirs = { ...barolo("w1"), producer: "Cantina Mario Fittizia", name: "Barolo Prova" };
    const review = read([theirs], "choose", { name: "Prova", appellation: "Barolo" });
    expect(haves(review.html())).toEqual([
      "This one is in your cellar, from 2019. Is it the same wine?",
    ]);
    expect(review.text()).toContain("The producer is written differently here");
    expect(review.text()).not.toContain("You have this wine");
  });

  it("comes after the one of which this very year is there", () => {
    cellar = [
      { wineId: "w1", year: 2016, count: 2 },
      { wineId: "w2", year: 2019, count: 1 },
    ];
    const [first, second] = haves(read([barolo("w1"), barolo("w2", "white")], "choose").html());
    expect(first).toContain("2019");
    expect(first).not.toContain("is added beside it");
    expect(second).toContain("from 2016");
  });

  it("of one name in two colours: each says its colour, also when the server gave no reasons", () => {
    const wines = [barolo("w1"), barolo("w2", "white")];
    const review = page(
      { producer: "Cantina Fittizia", name: "Barolo", type: null, countryCode: "IT" },
      {
        wines,
        over: {
          outcome: "choose",
          matches: wines.map((wine) => ({ wine, score: 1 })),
          resolution: { status: "ambiguous", reasons: {}, records: [] },
        },
      },
    );
    const shown = review.html().split('data-testid="scan-candidate"').slice(1);
    expect(shown).toHaveLength(2);
    expect(shown[0]).toContain("Red · ");
    expect(shown[1]).toContain("White · ");
  });
});

describe("a label without a wine's name", () => {
  it("leaves the name empty, to be asked for: the producer does not stand in for it", () => {
    const review = page({ producer: "Cantina Fittizia", name: null });
    expect([review.value("Producer"), review.value("Wine name")]).toEqual(["Cantina Fittizia", ""]);
  });
});

describe("a record in the review of a scan", () => {
  it("fills in only what the label did not say, with its credit and what differs", async () => {
    const review = page();
    // no producer read: it is asked for, and the wine's name does not stand in for it
    expect([review.value("Producer"), review.value("Region")]).toEqual(["", ""]);
    await review.press(USE);
    expect([review.value("Producer"), review.value("Region")]).toEqual([
      "Domaine Fictif",
      "Alsace",
    ]);
    // what was read stays; what the record says of it stands at the field
    expect(review.value("Wine name")).toBe("Exemple");
    expect(review.text()).toContain("Fixture Wines says “Cuvée Exemple”. Check it.");
    expect(review.text()).toContain(CREDIT);
    expect(goOn.goOnTo).toHaveBeenCalledExactlyOnceWith("[data-record-used]");
    expect(review.html()).toContain("data-record-used");
    // it is used: not offered again
    expect(review.text()).not.toContain(USE);
  });

  it("takes over what differs with one tap, and gives all of it back", async () => {
    const review = page();
    await review.press(USE);
    await review.press("Choose Cuvée Exemple");
    expect(review.value("Wine name")).toBe("Cuvée Exemple");
    expect(review.text()).not.toContain("Check it.");
    expect(goOn.goOnFrom).toHaveBeenCalledTimes(1);
    await review.press(WITHOUT);
    expect(goOn.goOnFrom).toHaveBeenCalledTimes(2);
    expect(["Producer", "Wine name", "Region"].map(review.value)).toEqual(["", "Exemple", ""]);
    expect(review.html()).not.toContain("data-record-used");
    expect(review.text()).not.toContain(WITHOUT);
    // offered again, as before
    expect(review.text()).toContain(USE);
  });

  it("leaves what the person typed since alone when they go on without it", async () => {
    const review = page();
    await review.press(USE);
    await review.type("Producer", "Domaine Autre");
    expect(review.value("Region")).toBe("Alsace");
    expect(review.text()).toContain("Fixture Wines says “Domaine Fictif”. Check it.");
    await review.press(WITHOUT);
    expect([review.value("Producer"), review.value("Region")]).toEqual(["Domaine Autre", ""]);
  });

  it("keeps its credit while it is only compared with, and says that nothing is filled in", async () => {
    const review = page({ producer: "Domaine Autre", region: "Alsace" });
    await review.press(USE);
    expect(review.value("Producer")).toBe("Domaine Autre");
    expect(review.text()).toContain("Nothing here is filled in from Fixture Wines");
    expect(review.text()).toContain("Fixture Wines says “Domaine Fictif”. Check it.");
    expect(review.text()).toContain(CREDIT);
  });

  it("says so too once the person has changed everything it filled in", async () => {
    const review = page();
    await review.press(USE);
    expect(review.text()).not.toContain("Nothing here is filled in");
    await review.type("Producer", "Domaine Autre");
    await review.type("Region", "Bourgogne");
    expect(review.text()).toContain("Nothing here is filled in from Fixture Wines");
    expect(review.text()).toContain(CREDIT);
  });
});

describe("the review of a photo that was not read", () => {
  it("starts with no kind chosen, so that nothing nobody said is kept over a record", () => {
    const review = page({}, { over: { outcome: "unread", reason: "consent", facts: null } });
    const kinds = review
      .html()
      .split('data-check="type"')[1]!
      .split('data-check="countryCode"')[0]!;
    expect(kinds).toContain('aria-pressed="false"');
    expect(kinds).not.toContain('aria-pressed="true"');
    expect(review.text()).toContain("Which kind of wine is it?");
  });
});

describe("a new wine that looks like one the household has", () => {
  const theirs: WineSummary = {
    id: "w1",
    producer: "Domaine Fictif",
    name: "Cuvée Exemple",
    type: "white",
    countryCode: "FR",
    region: null,
  };
  const near = () =>
    page({ producer: "Domaine Fictif", name: "Cuvée Exemples" }, { wines: [theirs] });

  it("names it, and takes it with one tap", async () => {
    const review = near();
    expect(review.text()).toContain("It looks like a wine you have");
    expect(review.html()).toMatch(/data-testid="near-wine".*?Domaine Fictif · Cuvée Exemple</);
    await review.press("It is this one");
    // the wine is chosen, in place of the fields
    expect(review.html()).not.toContain('data-testid="scan-review-new"');
    expect(review.text()).not.toContain("It looks like a wine you have");
    expect(goOn.goOnTo).toHaveBeenCalledExactlyOnceWith('[data-testid="scan-review-wine"]');
  });

  it("is not asked about again once it is another wine", async () => {
    const review = near();
    await review.press("It is another wine");
    expect(review.text()).not.toContain("It looks like a wine you have");
    expect(review.html()).not.toContain('data-testid="near-wine"');
    expect(review.value("Wine name")).toBe("Cuvée Exemples");
    await review.type("Wine name", "Cuvée Exempl");
    expect(review.html()).not.toContain('data-testid="near-wine"');
  });
});
