import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ContributionState } from "@cellr/domain";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

const { BottlePhotoContribution, contributionKey, notePlaces, rolesOf } =
  await import("./bottle-photo");

/**
 * The wine page's contribution state as it is first drawn (no browser: nothing is tapped here; withdrawing itself is
 * in e2e/scan-photo-invite.spec.ts, and its rules in supabase/tests/99_bottle_photo_roles.test.sql).
 */
const WINE = "5f0c3f0e-6f0a-4a57-9d7e-0c7f2d0f3a11";
const VINTAGE = "8b1f4c2e-3d5a-4e6f-9a7b-1c2d3e4f5a6b";
const MINE = { id: "0d2f6a1e-1b2c-4d3e-8f4a-5b6c7d8e9f0a", sentAt: "2026-12-02T10:00:00Z" };

function draw(node: ReactNode, state: ContributionState | null, locale: "en" | "nl" = "en") {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(contributionKey(WINE), state);
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : nl} timeZone="UTC">
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}
const contribution = <BottlePhotoContribution vintageId={VINTAGE} wineId={WINE} wine="Grand Vin" />;

describe("withdrawing, on the wine's page", () => {
  it("is offered quietly under the thank-you while my contribution is still waiting", () => {
    const html = draw(contribution, {
      wineId: WINE,
      status: "submitted",
      points: 10,
      mine: { ...MINE, points: 10, withdrawable: true },
    });
    expect(html).toContain('data-testid="bottle-photo-received"');
    expect(html).toContain("Photos received");
    expect(html).toContain('data-testid="bottle-photo-withdraw"');
    expect(html).toContain("Withdraw my photos");
    // the confirmation says what goes, what goes back, and what stays
    expect(html).toContain("Your bottle photos of this wine are deleted");
    expect(html).toContain("The 10 points you earned for them go back too.");
    expect(html).toContain(
      "A bottle picture CELLR has already published is a separate thing and stays, until you delete your account: then a picture made from your photos is taken down too.",
    );
    expect(html).toContain("Withdraw and delete");
    expect(html).toContain("Keep my photos");
  });

  it("says nothing about points for a contribution that earned none", () => {
    const html = draw(contribution, {
      wineId: WINE,
      status: "submitted",
      points: 10,
      mine: { ...MINE, points: 0, withdrawable: true },
    });
    expect(html).toContain("Withdraw my photos");
    expect(html).not.toContain("go back too");
  });

  it.each([
    ["a picture was published from it", { ...MINE, points: 10, withdrawable: false }],
    ["the server does not say which contribution is mine (before its database step)", undefined],
  ])("is not offered when %s", (_, mine) => {
    const html = draw(contribution, {
      wineId: WINE,
      status: "submitted",
      points: 10,
      ...(mine ? { mine } : {}),
    });
    expect(html).toContain("Photos received");
    expect(html).not.toContain("bottle-photo-withdraw");
  });

  it("is not there for a wine I sent nothing for", () => {
    const html = draw(contribution, { wineId: WINE, status: "eligible", points: 0 });
    expect(html).toContain('data-testid="bottle-photo-ask"');
    expect(html).not.toContain("bottle-photo-withdraw");
  });

  it("speaks Dutch", () => {
    const html = draw(
      contribution,
      {
        wineId: WINE,
        status: "submitted",
        points: 10,
        mine: { ...MINE, points: 10, withdrawable: true },
      },
      "nl",
    );
    expect(html).toContain("Mijn foto&#x27;s intrekken");
    expect(html).toContain("Intrekken en verwijderen");
    expect(html).toContain("blijft staan");
  });
});

describe("the roles sent with the files", () => {
  const file = (name: string) => new File([name], `${name}.jpg`, { type: "image/jpeg" });

  it("are the places the picker gave, in the order of the files", () => {
    const [a, b] = [file("a"), file("b")];
    notePlaces([
      { file: a, role: "front" },
      { file: b, role: "extra" },
    ]);
    expect(rolesOf([a, b])).toEqual(["front", "extra"]);
    expect(rolesOf([a])).toEqual(["front"]);
  });

  it("are left out altogether when a file has no place, or they do not make a contribution", () => {
    const [a, b, c] = [file("a"), file("b"), file("c")];
    notePlaces([
      { file: a, role: "front" },
      { file: b, role: "back" },
    ]);
    expect(rolesOf([a, c])).toBeNull(); // one file was never placed
    expect(rolesOf([b])).toBeNull(); // no front
    expect(rolesOf([c])).toBeNull();
  });
});
