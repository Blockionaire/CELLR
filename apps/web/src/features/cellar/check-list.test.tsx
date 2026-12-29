import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  checkFields,
  checkListOf,
  recordDifferences,
  type CatalogSearchHit,
  type CheckInput,
  type ScanResult,
} from "@cellr/domain";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { ScanReview } from "@/features/scan/scan-review";
import { ToastProvider } from "@/ui/toast";
import { CheckList } from "./check-list";
import { NewWineForm, WineFields, type WineFieldsValue } from "./new-wine-form";

vi.mock("next/navigation", async (original) => ({
  ...(await original<object>()),
  useRouter: () => ({ push: () => undefined, refresh: () => undefined }),
}));

/** What the website says of the checks, drawn once: the rules themselves are tested in packages/domain. */
const NOW = new Date("2026-12-29T12:00:00Z");
const draw = (node: ReactNode, locale: "en" | "nl" = "en") =>
  renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider
        locale={locale}
        messages={locale === "en" ? en : nl}
        timeZone="Europe/Amsterdam"
        onError={(error) => {
          throw error;
        }}
      >
        <ToastProvider>{node}</ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const wine = (over: Partial<WineFieldsValue> = {}): WineFieldsValue => ({
  producer: "Trimbach",
  name: "Réserve",
  type: "white",
  countryCode: "FR",
  region: "Alsace",
  appellation: "",
  grapes: "Riesling",
  ...over,
});
const fieldsHtml = (value: WineFieldsValue, more = {}, locale: "en" | "nl" = "en") =>
  draw(
    <WineFields
      value={value}
      onChange={() => undefined}
      producers={[]}
      preview={false}
      {...more}
    />,
    locale,
  );

describe("the check list on the website", () => {
  const list = (over: Partial<CheckInput> = {}) => {
    const fields = over.fields === undefined ? wine() : over.fields;
    return draw(
      <CheckList
        fields={fields}
        lines={checkListOf(
          { label: "read", year: 2017, inCellar: { kind: "new" }, ...over, fields },
          NOW,
        )}
        onSeen={() => undefined}
      />,
    );
  };

  it("ticks what fits, and has nothing to tap then", () => {
    const html = list();
    expect(text(html)).toContain("Nothing stands out.");
    expect(text(html)).toContain("Country and region belong together , fine");
    expect(html).not.toContain("<button");
  });

  it("makes a line that asks for a look a button to its field, and says when something is not known", () => {
    const html = list({ fields: wine({ producer: "Riesling", region: "Clos Inconnu" }) });
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toMatch(/data-check-line="maker" data-state="check"[^>]*><button/);
    expect(html).toContain('data-check-line="place" data-state="unknown"');
    expect(text(html)).toContain("1 thing to look at.");
  });

  it("lets a label that was hard to read be said to be checked", () => {
    expect(text(list({ label: "hard" }))).toContain("I checked it");
  });
});

describe("the wine's fields on the website", () => {
  it("say what to look at, with one tap, in both languages", () => {
    const html = text(fieldsHtml(wine({ producer: "Gewurztraminer", grapes: "" })));
    expect(html).toContain("“Gewurztraminer” is a grape. Who made the wine?");
    expect(html).toContain("Put it under Grapes");
    expect(text(fieldsHtml(wine({ type: "red" })))).toContain("Riesling is a white grape.");
    expect(text(fieldsHtml(wine({ grapes: "Reisling" })))).toContain("Choose Riesling");
    for (const locale of ["en", "nl"] as const)
      for (const over of [
        { producer: "Chablis" },
        { producer: "Vin Rouge" },
        { type: "red" as const },
        { grapes: "Reisling" },
        { countryCode: "IT" },
      ]) {
        expect(checkFields(wine(over), NOW)).toHaveLength(1);
        expect(text(fieldsHtml(wine(over), {}, locale))).not.toMatch(/[{}]/);
      }
    expect(fieldsHtml(wine())).not.toContain("bg-accent/10");
  });

  it("show what a record says where it differs, and keep what is there", () => {
    const hit = {
      producer: "Trimbach",
      name: "Réserve",
      type: "red",
      countryCode: "IT",
      region: null,
    };
    const differs = recordDifferences(wine(), hit as CatalogSearchHit);
    const html = fieldsHtml(wine(), {
      record: { provider: "Fixture Wines", differs, onTake: () => undefined },
    });
    expect(html.match(/data-testid="record-differs"/g)).toHaveLength(2);
    expect(text(html)).toContain("Fixture Wines says “Italy”. Check it.");
    expect(html).toContain('value="Trimbach"');
  });

  it("has the list in the form for a wine typed by hand, once there is something to check", () => {
    const form = (name: string) =>
      draw(<NewWineForm initialName={name} producers={[]} onCreated={() => undefined} />);
    expect(form("")).not.toContain('data-testid="check-list"');
    expect(form("Réserve")).toContain('data-check-line="maker" data-state="check"');
    // the vintage is asked on the next step
    expect(form("Réserve")).not.toContain('data-check-line="year"');
  });
});

describe("the review of a scan: ALSACE, GEWURZTRAMINER, and no maker's name", () => {
  const result = (over: Partial<NonNullable<ScanResult["facts"]>> = {}) =>
    ({
      outcome: "new",
      image: { id: "i", url: "/x.jpg", thumbUrl: "/x.jpg", width: 10, height: 10 },
      facts: {
        producer: "Gewurztraminer",
        name: "Gewurztraminer",
        type: null,
        countryCode: "FR",
        region: null,
        appellation: "Alsace",
        year: 2019,
        nonVintage: false,
        grapes: [],
        abv: null,
        volumeMl: null,
        confidence: { producer: "high", name: "high", year: "low" },
        ...over,
      },
      matches: [],
    }) as unknown as ScanResult;
  const review = (r: ScanResult) =>
    draw(
      <ScanReview
        result={r}
        wines={[]}
        catalogSearch={false}
        currency="EUR"
        mode="single"
        inBatch={false}
        preferredPlaceId={null}
        spot={null}
        onSpotChange={() => undefined}
        onDone={() => undefined}
        onWished={() => undefined}
        onAgain={() => undefined}
        photoInvite={false}
        onInviteStep={() => undefined}
      />,
    );

  it("starts without a producer, asks who made it, and fills in the grape and the kind", () => {
    const html = review(result());
    expect(text(html)).toContain("“Gewurztraminer” is a grape. Who made the wine?");
    expect(text(html)).toContain("It is the producer's name");
    expect(html).toMatch(/data-check="producer"[^>]*value=""/);
    expect(html).toMatch(/data-check="grapes"[^>]*value="Gewurztraminer"/);
    expect(html).toContain('data-check-line="maker" data-state="check"');
  });

  it("asks whether a vintage that was hard to read is right", () => {
    expect(text(review(result()))).toContain("Is it 2019? Yes, 2019");
    const sure = result({ confidence: { producer: "high", name: "high", year: "high" } });
    expect(text(review(sure))).not.toContain("Yes, 2019");
  });
});
