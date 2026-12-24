import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Me } from "@cellr/domain";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import appEn from "../../../../mobile-expo/src/i18n/messages/mobile/onboarding.en.json";
import appNl from "../../../../mobile-expo/src/i18n/messages/mobile/onboarding.nl.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
const { OnboardingFlow } = await import("./onboarding-flow");

const first = (me: Partial<Me>) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <QueryClientProvider client={new QueryClient()}>
        <OnboardingFlow
          initialMe={
            { displayName: null, email: "a@example.test", households: [], ...me } as Me
          }
        />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  );

describe("the first screen after signing in", () => {
  it("a new person is asked whether they are 18 or older, and can sign out", () => {
    const page = first({});
    expect(page).toContain("First, one question");
    expect(page).toContain("I am 18 or older");
    expect(page).toContain("Step 1 of 3");
    expect(page).toContain("Sign out");
    expect(page).not.toContain("Who shares this cellar?");
  });

  it("somebody with a name has been here before and is not asked", () => {
    const page = first({ displayName: "Sam" });
    expect(page).toContain("Who shares this cellar?");
    expect(page).not.toContain("18 or older");
  });

  it("asks it in the iPhone app's own words", () => {
    for (const [web, app] of [
      [en, appEn],
      [nl, appNl],
    ] as const)
      for (const [key, text] of Object.entries(app.age))
        expect(web.onboarding.age[key as keyof typeof app.age], key).toBe(
          text.replaceAll("{app}", "CELLR"),
        );
  });
});
