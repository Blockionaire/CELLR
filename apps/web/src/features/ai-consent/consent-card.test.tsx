import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AI_CONSENT_VERSIONS,
  aiConsentView,
  type AiConsentPurpose,
  type AiConsentRecord,
  type Me,
} from "@cellr/domain";
import { meKey } from "@/features/account/hooks";
import { ToastProvider } from "@/ui/toast";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { AiConsentSection } from "./ai-section";
import { SommelierConsentCard } from "./sommelier";
import { WineConsentCard } from "./wine";

/**
 * The consent card as it is first drawn for each state of the person's record (no browser: nothing is clicked here;
 * what an answer sends is the hook's and the server's, tested in households/service.test.ts).
 */
const record = (
  purpose: AiConsentPurpose,
  over: Partial<AiConsentRecord> = {},
): AiConsentRecord => ({
  purpose,
  version: AI_CONSENT_VERSIONS[purpose],
  givenAt: "2026-12-20T10:00:00Z",
  withdrawnAt: null,
  revision: 1,
  ...over,
});

function draw(
  node: React.ReactNode,
  records: Partial<Record<AiConsentPurpose, AiConsentRecord>> = {},
  locale: "en" | "nl" = "en",
) {
  // fresh, as the app's own client keeps /me for a while: a drawn card is not in the middle of reading it again
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(meKey, {
    aiConsent: {
      wine: aiConsentView("wine", records.wine ?? null),
      sommelier: aiConsentView("sommelier", records.sommelier ?? null),
    },
  } as unknown as Me);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : nl} timeZone="UTC">
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const buttons = (html: string) => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)];

describe("asking for consent at first use", () => {
  it("never asked: the whole text, and allowing and declining as two equal choices", () => {
    const html = draw(<WineConsentCard />);
    expect(html).toContain(en.aiConsent.wine.title);
    for (const line of ["intro", "sent1", "sent2", "sent3", "outro"] as const)
      expect(html).toContain(en.aiConsent.wine[line].slice(0, 30));
    const [allow, decline] = buttons(html);
    expect(allow![1]).toContain("Allow");
    expect(decline![1]).toContain("Not now");
    // the same kind and size of button: only the label (and the name that says what it is for) differs
    const shape = (b: RegExpMatchArray) =>
      b[0].replace(b[1]!, "").replace(/aria-label="[^"]*"/, "");
    expect(shape(allow!)).toBe(shape(decline!));
  });

  it("shows only its own purpose's text", () => {
    const wine = draw(<WineConsentCard />);
    const sommelier = draw(<SommelierConsentCard />);
    expect(wine).not.toContain(en.aiConsent.sommelier.title);
    expect(sommelier).toContain(en.aiConsent.sommelier.title);
    expect(sommelier).not.toContain(en.aiConsent.wine.title);
  });

  it("allowed: nothing is drawn; another purpose's consent is not this one's", () => {
    expect(draw(<WineConsentCard />, { wine: record("wine") })).toBe("");
    expect(draw(<SommelierConsentCard />, { wine: record("wine") })).toContain(
      en.aiConsent.sommelier.title,
    );
  });

  it("said no before: one quiet line and Allow, not the question at every use; nothing before a capture", () => {
    const declined = { wine: record("wine", { withdrawnAt: "2026-12-21T10:00:00Z" }) };
    const html = draw(<WineConsentCard />, declined);
    expect(html).toContain(en.aiConsent.offNote);
    expect(html).not.toContain(en.aiConsent.wine.title);
    expect(buttons(html).map((b) => b[1])).toEqual([expect.stringContaining("Allow")]);
    expect(draw(<WineConsentCard askOnly />, declined)).toBe("");
  });

  it("a consent to an older text asks again, and says why", () => {
    const html = draw(<WineConsentCard />, {
      wine: record("wine", { version: "wine-2020-01-01" }),
    });
    expect(html).toContain(en.aiConsent.statusOutdated);
    expect(html).toContain(en.aiConsent.wine.title);
  });

  it("in Dutch too", () => {
    const html = draw(<WineConsentCard />, {}, "nl");
    expect(html).toContain(nl.aiConsent.wine.title);
    expect(html).toContain(nl.aiConsent.allow);
    expect(html).toContain(nl.aiConsent.decline);
  });
});

describe("the choices in the profile", () => {
  it("one row per purpose, with its state and the way to change it", () => {
    const html = draw(
      <ToastProvider>
        <AiConsentSection />
      </ToastProvider>,
      {
        wine: record("wine"),
        sommelier: record("sommelier", { withdrawnAt: "2026-12-21T10:00:00Z" }),
      },
    );
    expect(html).toContain('data-testid="ai-consent-row-wine" data-state="given"');
    expect(html).toContain('data-testid="ai-consent-row-sommelier" data-state="withdrawn"');
    expect(html).toContain("Allowed since December 20, 2026.");
    expect(html).toContain(en.aiConsent.statusWithdrawn);
    expect(buttons(html).map((b) => b[1])).toEqual([
      expect.stringContaining("Withdraw"),
      expect.stringContaining("Allow"),
    ]);
  });
});

describe("after the server refused for lack of consent", () => {
  it("the record says allowed (given elsewhere meanwhile): a way on, never nothing", () => {
    const html = draw(<WineConsentCard refused onAnswer={() => {}} />, { wine: record("wine") });
    expect(html).toContain('data-state="allowed-now"');
    expect(html).toContain(en.aiConsent.allowedNow);
    expect(buttons(html).map((b) => b[1])).toEqual([expect.stringContaining(en.common.retry)]);
  });

  it("with nothing to try again on the screen, an allowed record draws nothing", () => {
    expect(draw(<WineConsentCard refused />, { wine: record("wine") })).toBe("");
  });

  it("a no on record: the quiet line and Allow, as before", () => {
    const html = draw(<WineConsentCard refused onAnswer={() => {}} />, {
      wine: record("wine", { withdrawnAt: "2026-12-21T10:00:00Z" }),
    });
    expect(html).toContain('data-state="declined"');
    expect(html).toContain(en.aiConsent.offNote);
  });
});

describe("for a screen reader", () => {
  it("every button names its purpose, and two cards on one page have headings of their own", () => {
    const html = draw(
      <>
        <WineConsentCard />
        <SommelierConsentCard />
      </>,
    );
    const labels = [...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]);
    expect(labels).toEqual([
      `Allow: ${en.aiConsent.wine.name}`,
      `Not now: ${en.aiConsent.wine.name}`,
      `Allow: ${en.aiConsent.sommelier.name}`,
      `Not now: ${en.aiConsent.sommelier.name}`,
    ]);
    const ids = [...html.matchAll(/<h2 id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(html).toContain(`aria-labelledby="${id}"`);
  });
});

describe("agreeing in the profile", () => {
  const profile = (records: Partial<Record<AiConsentPurpose, AiConsentRecord>>) =>
    draw(
      <ToastProvider>
        <AiConsentSection />
      </ToastProvider>,
      records,
    );

  it("never asked, or the text changed: the whole text open, and Allow and Not now as equals", () => {
    const html = profile({ sommelier: record("sommelier", { version: "sommelier-2020-01-01" }) });
    for (const purpose of ["wine", "sommelier"] as const) {
      expect(html).toContain(`data-testid="ai-consent-text-${purpose}"`);
      expect(html).toContain(en.aiConsent[purpose].outro.slice(0, 40));
    }
    expect(html).not.toContain("<details");
    const named = buttons(html);
    expect(named.map((b) => b[1])).toEqual([
      expect.stringContaining("Allow"),
      expect.stringContaining("Not now"),
      expect.stringContaining("Allow"),
      expect.stringContaining("Not now"),
    ]);
    // the same kind and size of button: only the label and its name differ
    const shape = (b: RegExpMatchArray) =>
      b[0].replace(b[1]!, "").replace(/aria-label="[^"]*"/, "");
    expect(shape(named[0]!)).toBe(shape(named[1]!));
  });

  it("after a no, the text stays in view next to Allow; only a standing agreement folds it away", () => {
    const html = profile({
      wine: record("wine"),
      sommelier: record("sommelier", { withdrawnAt: "2026-12-21T10:00:00Z" }),
    });
    expect(html).not.toContain('data-testid="ai-consent-text-wine"');
    expect(html).toContain('data-testid="ai-consent-text-sommelier"');
    expect(html).toContain(`aria-label="Withdraw: ${en.aiConsent.wine.name}"`);
    expect(html).toContain(`aria-label="Allow: ${en.aiConsent.sommelier.name}"`);
  });
});
