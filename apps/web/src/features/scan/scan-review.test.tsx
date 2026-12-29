import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CatalogSearchHit, ScanResult } from "@cellr/domain";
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

/** A record of an external source in the review of a scan, as a person uses it: tapped, changed, and left again. */
const draw = (node: ReactNode) =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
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

const page = (facts: Partial<NonNullable<ScanResult["facts"]>> = {}) => {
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
  } as unknown as ScanResult;
  return livePage(draw, () =>
    ScanReview({
      result,
      wines: [],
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

describe("a record in the review of a scan", () => {
  it("fills in only what the label did not say, with its credit and what differs", async () => {
    const review = page();
    // the only name on the label stands in for the maker, until something better is known
    expect([review.value("Producer"), review.value("Region")]).toEqual(["Exemple", ""]);
    await review.press(USE);
    expect([review.value("Producer"), review.value("Region")]).toEqual([
      "Domaine Fictif",
      "Alsace",
    ]);
    // what was read stays; what the record says of it stands at the field
    expect(review.value("Wine name")).toBe("Exemple");
    expect(review.text()).toContain("Fixture Wines says “Cuvée Exemple”. Check it.");
    expect(review.text()).toContain(CREDIT);
    // it is used: not offered again
    expect(review.text()).not.toContain(USE);
  });

  it("takes over what differs with one tap, and gives all of it back", async () => {
    const review = page();
    await review.press(USE);
    await review.press("Choose Cuvée Exemple");
    expect(review.value("Wine name")).toBe("Cuvée Exemple");
    expect(review.text()).not.toContain("Check it.");
    await review.press(WITHOUT);
    expect(["Producer", "Wine name", "Region"].map(review.value)).toEqual([
      "Exemple",
      "Exemple",
      "",
    ]);
    expect(review.text()).not.toContain(CREDIT);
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
