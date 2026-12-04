import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CatalogRecordPage, CatalogSearchHit } from "@cellr/domain";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { NewWineForm } from "@/features/cellar/new-wine-form";
import { RecordScreen } from "@/features/wine-ratings/record-screen";
import { creditOfHit, creditOfRecordPage, creditsOfHits, RecordCredit } from "./record-credit";

/**
 * The credit of an external record (ACTIVATION.md B4: "the licence and attribution are shown to people verbatim
 * wherever a record is shown"; the stop rule of phase D: "any external row shown without its credit"). Every source,
 * record and citation here is fictitious.
 */
const CITATION =
  "Doe, J. & Roe, R. (2023). A Fictitious Wine Dataset. Journal of Test Fixtures, 1(1), 1. doi:10.0000/test";
const PROVIDER = {
  id: "fixture",
  name: "Fixture Wines",
  license: "CC0-1.0",
  licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
  attribution: CITATION,
  scope: "public" as const,
  modified: true,
};
const RECORD_ID = "3b1d6c2e-8f4a-4e1b-9c3d-2a1b0c9d8e7f";
const hit = (over: Partial<CatalogSearchHit> = {}): CatalogSearchHit => ({
  kind: "record",
  wineId: null,
  recordId: RECORD_ID,
  producer: "Domaine Fictif",
  name: "Cuvée Test",
  matchedAlias: null,
  type: "red",
  countryCode: "FR",
  region: "Bourgogne",
  source: "provider",
  verified: false,
  match: "exact",
  bottles: 0,
  provider: PROVIDER,
  vintages: [2019],
  ...over,
});
const PAGE: CatalogRecordPage = {
  recordId: RECORD_ID,
  producer: "Domaine Fictif",
  name: "Cuvée Test",
  wineType: "red",
  countryCode: "FR",
  region: "Bourgogne",
  appellation: null,
  vintages: [2019, 2018],
  nonVintage: true,
  modified: false,
  provider: {
    id: "fixture",
    name: "Fixture Wines",
    license: "CC0-1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    attribution: CITATION,
    homepage: null,
  },
};

function draw(node: ReactNode, locale: "en" | "nl" = "en") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : nl} timeZone="UTC">
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

describe("the credit of an external record", () => {
  it("comes from the record's own source, and a CELLR wine has none", () => {
    expect(creditOfHit(hit())).toEqual({
      name: "Fixture Wines",
      attribution: CITATION,
      license: "CC0-1.0",
      licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      modified: true,
    });
    expect(
      creditOfHit(hit({ kind: "wine", wineId: RECORD_ID, recordId: null, provider: null })),
    ).toBeNull();
    expect(creditOfRecordPage(PAGE)).toMatchObject({ name: "Fixture Wines", modified: false });
  });

  it("is listed once per source among the results, in the order shown", () => {
    const other = { ...PROVIDER, id: "other", name: "Other Source", attribution: null };
    const credits = creditsOfHits([
      hit(),
      hit({ kind: "wine", provider: null, recordId: null, wineId: RECORD_ID }),
      hit({ recordId: "4b1d6c2e-8f4a-4e1b-9c3d-2a1b0c9d8e7f", provider: other }),
      hit({ recordId: "5b1d6c2e-8f4a-4e1b-9c3d-2a1b0c9d8e7f" }),
    ]);
    expect(credits.map((c) => c.name)).toEqual(["Fixture Wines", "Other Source"]);
  });

  it("shows the attribution and the licence verbatim, the licence link, the changes and no endorsement", () => {
    const html = draw(<RecordCredit source={creditOfHit(hit())!} />);
    expect(text(html)).toContain(
      `Source: ${CITATION} · licence CC0-1.0 · modified by CELLR · not verified by CELLR`,
    );
    expect(html).toContain('href="https://creativecommons.org/publicdomain/zero/1.0/"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(text(html)).toContain(
      "Fixture Wines is not affiliated with and does not endorse CELLR.",
    );
    const nlHtml = text(draw(<RecordCredit source={creditOfHit(hit())!} />, "nl"));
    expect(nlHtml).toContain(`Bron: ${CITATION} · licentie CC0-1.0 · bewerkt door CELLR`);
    expect(nlHtml).toContain(
      "Fixture Wines is niet verbonden aan CELLR en onderschrijft CELLR niet.",
    );
  });

  it("names the source when it gives no attribution, and never links a licence URL that is not http(s)", () => {
    const html = draw(
      <RecordCredit
        source={{ ...creditOfHit(hit())!, attribution: null, licenseUrl: "javascript:alert(1)" }}
      />,
    );
    expect(text(html)).toContain("Source: Fixture Wines · licence CC0-1.0");
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain('data-testid="record-credit-license"');
  });

  it("is on a record's own page, also before (or without) any ratings", () => {
    const html = draw(<RecordScreen record={PAGE} community={false} />);
    expect(html).toContain('data-testid="record-credit"');
    expect(text(html)).toContain(`Source: ${CITATION} · licence CC0-1.0 · not verified by CELLR`);
    expect(text(html)).not.toContain("modified by CELLR"); // this record was not changed
  });

  it("is in the 'new wine' form a record started, with the notice", () => {
    const html = draw(
      <NewWineForm
        initialName=""
        producers={[]}
        notice="These details come from Fixture Wines."
        credit={<RecordCredit source={creditOfHit(hit())!} />}
        onCreated={() => undefined}
      />,
    );
    expect(html).toContain('data-testid="new-wine-notice"');
    expect(text(html)).toContain(`Source: ${CITATION}`);
  });
});
