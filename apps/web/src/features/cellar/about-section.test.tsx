import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { livePage } from "@/test/pressing";
import en from "../../../messages/en.json";
import { AboutSection } from "./wine-insight";

vi.mock("react", async (real) => (await import("@/test/pressing")).keepingState(await real()));
vi.mock("@/ui/button", async (real) =>
  (await import("@/test/pressing")).pressableButton(await real()),
);
const page = vi.hoisted(() => ({
  insight: null as object | null,
  write: vi.fn(),
  /** What the consent card does with the person's answer; null when the card is not on the page. */
  answer: null as ((given: boolean) => void) | null,
}));
vi.mock("@/features/insights/hooks", async (original) => ({
  ...(await original<object>()),
  useInsight: () => ({ data: { ready: true, insight: page.insight } }),
  useGenerateInsight: () => ({ isPending: false, mutateAsync: page.write }),
  useServerWriting: () => false,
}));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<object>()),
  useQuery: () => ({ data: false }),
}));
vi.mock("@/features/ai-consent/wine", () => ({
  WineConsentCard: ({ onAnswer }: { onAnswer: (given: boolean) => void }) => {
    page.answer = onAnswer;
    return "the consent card";
  },
}));

const words = {
  ...{ summary: "Dit is een wijn.", style: "", grapes: [], tasting: "", aging: "", pairings: [] },
  ...{ serving: null, decantMinutes: null, abvPercent: null, drinkWindow: null, structure: null },
  ...{ flavors: [], pairingKinds: [], sources: [], evidence: null, value: null },
  ...{ confidence: "high", researched: true, version: 1 },
};
const stored = (over: object) => ({
  ...{ output: words, model: "m", generatedAt: "2026-12-01T10:00:00Z" },
  ...over,
});
const open = () =>
  livePage(
    (node: ReactNode) => {
      page.answer = null;
      return renderToStaticMarkup(
        <NextIntlClientProvider locale="en" messages={en} timeZone="Europe/Amsterdam">
          {node}
        </NextIntlClientProvider>,
      );
    },
    () => AboutSection({ vintageId: "v1", title: "About", children: null }),
  );
const noConsent = () => new ApiError("CONSENT_REQUIRED", "", false);

/** What each button about the profile asks for, and that the same is asked again after the consent. */
describe("asking for a wine's profile", () => {
  beforeEach(() => {
    page.write.mockReset().mockResolvedValue({});
    page.insight = null;
  });

  it("in another language: says so, and the button asks for it in the person's", async () => {
    page.insight = stored({ language: "nl", rewriteIn: "en" });
    const about = open();
    expect(about.text()).toContain("Written in Dutch.");
    await about.press("Write it in English");
    expect(page.write.mock.calls).toEqual([[{ rewriteIn: "en" }]]);
  });

  it("one that could not be kept says so, and any other does not", () => {
    page.insight = stored({ language: "en", kept: false });
    expect(open().text()).toContain(en.insights.notKept);
    page.insight = stored({ language: "en" });
    expect(open().text()).not.toContain(en.insights.notKept);
  });

  it("without consent for it, the same is asked again once it is given: in that language", async () => {
    page.insight = stored({ language: "nl", rewriteIn: "en" });
    page.write.mockRejectedValueOnce(noConsent());
    const about = open();
    await about.press("Write it in English");
    expect(about.text()).toContain("the consent card");
    page.answer!(true);
    await vi.waitFor(() => expect(page.write).toHaveBeenCalledTimes(2));
    expect(page.write.mock.calls[1]).toEqual([{ rewriteIn: "en" }]);
  });

  it("a first profile names no language, before the consent or after", async () => {
    page.write.mockRejectedValueOnce(noConsent());
    const about = open();
    await about.press("Tell me about this wine");
    page.answer!(true);
    await vi.waitFor(() => expect(page.write).toHaveBeenCalledTimes(2));
    expect(page.write.mock.calls).toEqual([[{}], [{}]]);
  });

  it("not allowed: nothing is asked again", async () => {
    page.write.mockRejectedValueOnce(noConsent());
    const about = open();
    await about.press("Tell me about this wine");
    page.answer!(false);
    expect(page.write).toHaveBeenCalledTimes(1);
  });
});
