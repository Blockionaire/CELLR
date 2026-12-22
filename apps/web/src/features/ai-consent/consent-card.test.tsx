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
  const client = new QueryClient();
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
    // the same kind and size of button: only the label differs
    expect(allow![0].replace(allow![1]!, "")).toBe(decline![0].replace(decline![1]!, ""));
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
