import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { BulkProfilesView } from "./bulk-profiles";
import type { EnrichmentEntry, EnrichmentView, EnrichState, FailReason } from "./enrichment";

/**
 * The section as it is first drawn for each state of the queue (no browser: nothing is clicked here). What matters
 * at this level: which action is offered when, that the cost is said before the paid tap, and that there is exactly
 * one live region however many wines are listed.
 */
const entry = (
  n: number,
  state: EnrichState,
  reason: FailReason | null = null,
): EnrichmentEntry => ({
  vintageId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  wine: `Château ${n}`,
  year: n === 9 ? null : 2010 + n,
  state,
  reason,
});

function view(entries: EnrichmentEntry[], over: Partial<EnrichmentView> = {}): EnrichmentView {
  const count = (...s: EnrichState[]) =>
    entries.filter((e) => s.includes(e.state) && !e.server).length;
  return {
    entries,
    phase: null,
    halt: null,
    total: entries.length,
    available: count("available"),
    missing: count("pending", "skipped"),
    serverWriting: entries.filter((e) => e.server).length,
    failed: count("failed"),
    elsewhere: false,
    ...over,
  };
}

function draw(v: EnrichmentView, locale: "en" | "nl" = "en") {
  const noop = () => {};
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : nl} timeZone="UTC">
      <BulkProfilesView view={v} onStart={noop} onStop={noop} onRetry={noop} />
    </NextIntlClientProvider>,
  );
}

const has = (html: string, testid: string) => html.includes(`data-testid="${testid}"`);
const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("the profiles of a finished batch", () => {
  it("wines the server is writing: said so, per row and once in all, and not in 'Write N'", () => {
    const html = draw(
      view([
        entry(1, "pending"),
        { ...entry(2, "pending"), server: true },
        { ...entry(3, "pending"), server: true },
      ]),
    );
    expect(html).toContain(
      "2 profiles are being written. This may take a few minutes; any that do not appear can be asked for here.",
    );
    expect(count(html, "May take a few minutes")).toBe(2);
    expect(html).toContain("Write 1 profile");
    // only the server's: nothing to write, nothing to put off
    const only = draw(view([{ ...entry(2, "pending"), server: true }]), "nl");
    expect(only).toContain(
      "1 profiel wordt geschreven. Dat kan een paar minuten duren; verschijnt het niet, dan kun je het hier aanvragen.",
    );
    for (const id of ["write", "not-now", "ask"])
      expect(has(only, `bulk-profiles-${id}`), id).toBe(false);
  });

  it("draws nothing before the batch added a wine", () => {
    expect(draw(view([]))).toBe("");
  });

  it("all profiles there: says so, offers nothing, promises nothing", () => {
    const html = draw(view([entry(1, "available"), entry(2, "available")]));
    expect(html).toContain("All 2 wines have their profile.");
    for (const id of ["write", "retry", "stop", "not-now", "ask"])
      expect(has(html, `bulk-profiles-${id}`), id).toBe(false);
    expect(html).not.toContain("later, on the wine");
  });

  it("many missing: one tap, with the cost said plainly, and a way to say not now", () => {
    const html = draw(view(Array.from({ length: 6 }, (_, i) => entry(i + 1, "pending"))));
    expect(html).toContain("Write 6 profiles");
    expect(html).toContain("6 wines have no profile yet.");
    expect(html).toContain("AI request that counts toward your hourly limit");
    expect(has(html, "bulk-profiles-not-now")).toBe(true);
    expect(html).toContain("You can always have a profile written later");
    expect(has(html, "bulk-profiles-stop")).toBe(false);
  });

  it("one missing: singular", () => {
    const html = draw(view([entry(1, "available"), entry(2, "pending")]));
    expect(html).toContain("Write 1 profile<");
    expect(html).toContain("1 wine has no profile yet.");
  });

  it("left for later: can still be written, without asking 'not now' again", () => {
    const html = draw(view([entry(1, "skipped"), entry(2, "skipped")]));
    expect(html).toContain("Write 2 profiles");
    expect(has(html, "bulk-profiles-not-now")).toBe(false);
    expect(count(html, ">Later<")).toBe(2);
  });

  it("checking: says so and offers nothing yet", () => {
    const html = draw(view([entry(1, "pending")], { phase: "checking" }));
    expect(html).toContain("Looking up what is already known");
    for (const id of ["write", "retry", "stop", "ask"])
      expect(has(html, `bulk-profiles-${id}`), id).toBe(false);
  });

  it("writing: progress and Stop, nothing else", () => {
    const html = draw(
      view([entry(1, "available"), entry(2, "working"), entry(3, "pending")], { phase: "writing" }),
    );
    expect(html).toContain("Writing profiles: 1 of 3 ready.");
    expect(has(html, "bulk-profiles-stop")).toBe(true);
    expect(has(html, "bulk-profiles-write")).toBe(false);
    expect(has(html, "bulk-profiles-retry")).toBe(false);
    expect(html).toContain("Writing…");
    expect(html).toContain("motion-safe:animate-pulse");
  });

  it("the hourly limit: said once, with Try again and no promise of a count", () => {
    const html = draw(
      view([entry(1, "available"), entry(2, "failed", "limit"), entry(3, "pending")], {
        halt: "limit",
      }),
    );
    expect(html).toContain("Your hourly limit for profiles is reached.");
    expect(html).toContain("Limit reached");
    expect(has(html, "bulk-profiles-retry")).toBe(true);
    expect(has(html, "bulk-profiles-write")).toBe(false);
    expect(has(html, "bulk-profiles-ask")).toBe(false);
  });

  it.each([
    ["unavailable", "The AI isn&#x27;t answering right now."],
    ["offline", "No connection. This goes on when you&#x27;re back online."],
  ] as const)("stopped for %s: the reason and Try again", (halt, text) => {
    const html = draw(view([entry(1, "pending")], { halt }));
    expect(html).toContain(text);
    expect(has(html, "bulk-profiles-retry")).toBe(true);
  });

  it("a wine that failed, the rest written: Try again", () => {
    const html = draw(view([entry(1, "available"), entry(2, "failed", "unavailable")]));
    expect(html).toContain("1 of 2 wines have a profile.");
    expect(html).toContain("No answer");
    expect(has(html, "bulk-profiles-retry")).toBe(true);
  });

  it("profiles not switched on: one calm line, no list, no action", () => {
    const html = draw(view([entry(1, "pending")], { halt: "ai-off" }));
    expect(html).toContain("switched on here yet");
    expect(html).not.toContain("<ul");
    expect(html).not.toContain("<button");
  });

  it("being written in another tab: says so, offers nothing", () => {
    const html = draw(view([entry(1, "pending")], { elsewhere: true }));
    expect(html).toContain("being written in another tab");
    expect(html).not.toContain("<button");
  });

  it("one live region for the whole section, however many wines", () => {
    const html = draw(view(Array.from({ length: 20 }, (_, i) => entry(i + 1, "pending"))));
    expect(count(html, 'role="status"')).toBe(1);
    expect(count(html, "aria-live")).toBe(0);
    expect(count(html, 'data-testid="bulk-profile-row"')).toBe(20);
  });

  it("every row leads to the wine's page and is tall enough to tap", () => {
    const html = draw(view([entry(1, "pending"), entry(9, "available")]));
    expect(html).toContain('href="/cellar/00000000-0000-4000-8000-000000000001"');
    expect(count(html, "min-h-11")).toBe(2);
    // the year as written, never "2,011"; a non-vintage wine has none
    expect(html).toContain("Château 1 2011");
    expect(html).toContain(">Château 9<");
  });

  it("every state and reason has its words, in both languages", () => {
    const all: EnrichmentEntry[] = [
      entry(1, "available"),
      entry(2, "pending"),
      entry(3, "working"),
      entry(4, "skipped"),
      entry(5, "failed", "limit"),
      entry(6, "failed", "unavailable"),
      entry(7, "failed", "offline"),
      entry(8, "failed", "error"),
      entry(9, "failed", "ai-off"),
      entry(10, "failed", null),
    ];
    for (const locale of ["en", "nl"] as const)
      for (const halt of [null, "limit", "unavailable", "offline", "ai-off", "error"] as const)
        for (const phase of [null, "checking", "writing"] as const)
          // a message that is missing is drawn as its key path
          expect(draw(view(all, { halt, phase }), locale)).not.toContain("bulkProfiles.");
    const dutch = draw(view(all), "nl");
    for (const text of [
      "Profiel klaar",
      "Wacht",
      "Bezig…",
      "Later",
      "Limiet bereikt",
      "Niet gelukt",
    ])
      expect(dutch, text).toContain(text);
    expect(draw(view([entry(1, "pending"), entry(2, "pending")]), "nl")).toContain(
      "Schrijf 2 profielen",
    );
  });
});
