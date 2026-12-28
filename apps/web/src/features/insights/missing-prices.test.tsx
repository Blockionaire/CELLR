import { priceCard, type PriceRoundView } from "@cellr/domain";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { MissingPricesCard } from "./missing-prices";

vi.mock("@/features/ai-consent/wine", () => ({
  WineConsentCard: () => <div data-testid="consent" />,
}));

const LOCALES = ["en", "nl"] as const;
const view = (over: Partial<PriceRoundView> = {}): PriceRoundView => ({
  status: "ready",
  offered: true,
  askable: 41,
  next: 25,
  resting: 0,
  withoutYear: 0,
  otherSize: 0,
  monthDoneUntil: null,
  busy: false,
  elsewhere: false,
  round: null,
  ...over,
});
const round = (over: Partial<NonNullable<PriceRoundView["round"]>> = {}) => ({
  total: 25,
  done: 10,
  found: 6,
  none: 3,
  open: 1,
  stop: null,
  until: null,
  ...over,
});

function draw(v: PriceRoundView, locale: "en" | "nl" = "en") {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "en" ? en : nl}
      onError={(e) => {
        throw e;
      }}
      timeZone="UTC"
    >
      <MissingPricesCard card={priceCard(v)!} onAction={() => {}} />
    </NextIntlClientProvider>,
  );
}

/** Every state a screen can be in. */
const until = "2026-12-28T15:20:00.000Z";
const STATES: Record<string, PriceRoundView> = {
  ready: view({ resting: 2, withoutYear: 1, otherSize: 3 }),
  busy: view({ busy: true, round: round() }),
  finished: view({ askable: 0, next: 0, round: round({ done: 25 }) }),
  "nothing left": view({ askable: 0, next: 0, round: round({ total: 0, done: 0 }) }),
  resting: view({ askable: 0, next: 0, resting: 4 }),
  "left out": view({ askable: 0, next: 0, withoutYear: 1 }),
  "another tab": view({ elsewhere: true }),
  unread: view({ status: "failed" }),
  "hour, until": view({ round: round({ stop: "hour", until }) }),
  "month over": view({ monthDoneUntil: "2027-01-01T00:00:00.000Z" }),
  ...Object.fromEntries(
    (
      ["hour", "month", "budget", "consent", "off", "away", "offline", "barren", "person"] as const
    ).map((stop) => [
      `stopped: ${stop}`,
      view({
        monthDoneUntil: stop === "month" ? "2027-01-01T00:00:00.000Z" : null,
        round: round({ stop }),
      }),
    ]),
  ),
};

describe("the card of missing prices", () => {
  it.each(LOCALES)("has words for every state in %s, without money in any of them", (locale) => {
    for (const [name, state] of Object.entries(STATES)) {
      const html = draw(state, locale);
      expect(html, name).toContain('role="status"');
      expect(html, name).not.toMatch(/[$€]|dollar|USD|EUR|prices\./i);
    }
  });

  it("says how many wines and that it takes a while before the tap", () => {
    const html = draw(STATES.ready!);
    expect(html).toContain("41 wines in your cellar have no price yet.");
    expect(html).toContain("One round looks up 25 of these 41 wines.");
    expect(html).toContain("That can take a while");
    expect(html).toContain("Look up 25 prices");
    expect(draw(STATES.ready!, "nl")).toContain("Zoek 25 prijzen op");
  });

  it("shows how far it is with a way to stop, and one live region", () => {
    const html = draw(STATES.busy!);
    expect(html).toContain("10 of 25 wines done");
    expect(html).toContain('data-testid="missing-prices-stop"');
    expect(html.split('role="status"')).toHaveLength(2);
  });

  it("says from when it can go on", () => {
    expect(draw(STATES["hour, until"]!)).toMatch(/after \d{1,2}:\d{2}/);
    expect(draw(STATES["month over"]!)).toContain("new ones from Jan 1, 2027");
    expect(draw(STATES["month over"]!)).not.toContain("<button");
  });

  it("asks for the consent it needs, without a button of its own", () => {
    const html = draw(STATES["stopped: consent"]!);
    expect(html).toContain('data-testid="consent"');
    expect(html).not.toContain("<button");
  });
});
