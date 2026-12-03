import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ContributionState } from "@cellr/domain";
import { contributionKey, PhotoPicker, type PickedPhoto } from "@/features/cellar/bottle-photo";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { arrivedOutcome, ScanPhotoInvite } from "./photo-invite";

/**
 * The invitation and the picker as they are first drawn (no browser: nothing is clicked here; the flow itself is in
 * e2e/scan-photo-invite.spec.ts). What matters at this level: when the invitation is there at all, what each variant
 * holds, and that the three places are named and ordered.
 */
const WINE = "5f0c3f0e-6f0a-4a57-9d7e-0c7f2d0f3a11";

function draw(
  node: ReactNode,
  {
    status,
    locale = "en",
  }: { status?: ContributionState["status"] | [string, number]; locale?: "en" | "nl" } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  if (status) {
    const [state, points] = Array.isArray(status) ? status : [status, 0];
    client.setQueryData(contributionKey(WINE), { wineId: WINE, status: state, points });
  }
  return renderToStaticMarkup(
    <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : nl} timeZone="UTC">
      <QueryClientProvider client={client}>{node}</QueryClientProvider>
    </NextIntlClientProvider>,
  );
}

const photo = (name: string, role?: PickedPhoto["role"]): PickedPhoto => ({
  file: new File([name], `${name}.jpg`, { type: "image/jpeg" }),
  url: `blob:${name}`,
  ...(role ? { role } : {}),
});

const invite = (
  over: Partial<Parameters<typeof ScanPhotoInvite>[0]> = {},
): Parameters<typeof ScanPhotoInvite>[0] => ({
  wine: "new",
  hasArt: false,
  open: true,
  kept: [],
  onKeep: () => undefined,
  onStep: () => undefined,
  ...over,
});

describe("when the invitation is there", () => {
  it("is there for a new wine, as the card, with one way in and one way out", () => {
    const html = draw(<ScanPhotoInvite {...invite()} />);
    expect(html).toContain('data-testid="scan-photo-invite"');
    expect(html).toContain('data-variant="card"');
    expect(html).toContain('data-state="ask"');
    expect(html).toContain("Make your bottle visible in CELLR");
    expect(html).toContain("Add photos");
    expect(html).toContain('aria-label="Maybe later"');
    // a new wine has no status yet: no points are promised
    expect(html).not.toContain("points");
  });

  it("says in one line that it is optional and what one photo becomes; the rest is in the sheet", () => {
    const html = draw(<ScanPhotoInvite {...invite()} />);
    expect(html).toContain("Optional. One photo creates its digital CELLR bottle.");
    // compact: the framed bottle, not the wide drawing or a second paragraph
    expect(html).not.toContain("One photo of the whole bottle is enough.");
    // the way out is a real button beside the way in: one tap, no sheet
    const card = html.slice(0, html.indexOf("<dialog"));
    expect(card.match(/<button/g)).toHaveLength(2);
    const dutch = draw(<ScanPhotoInvite {...invite()} />, { locale: "nl" });
    expect(dutch).toContain("Optioneel. Eén foto maakt de digitale CELLR-fles.");
    expect(dutch).toContain('aria-label="Misschien later"');
  });

  it("once photos are kept, the card shows them instead of the explanation", () => {
    const html = draw(<ScanPhotoInvite {...invite({ kept: [photo("a", "front")] })} />);
    expect(html).not.toContain("Optional.");
    expect(html).toContain('data-testid="scan-photo-kept"');
  });

  it("is there for a wine of theirs that still needs photos, with the reward still to be earned", () => {
    const html = draw(<ScanPhotoInvite {...invite({ wine: { id: WINE } })} />, {
      status: "eligible",
    });
    expect(html).toContain("Add photos");
    expect(html).toContain("+10 points");
  });

  it.each([
    ["no wine is chosen yet", invite({ wine: null }), undefined],
    ["the wine has a published picture", invite({ wine: { id: WINE }, hasArt: true }), "eligible"],
    ["the status says a picture is published", invite({ wine: { id: WINE } }), "published"],
    ["they already sent photos of it", invite({ wine: { id: WINE } }), "submitted"],
    ["they were already rewarded for it", invite({ wine: { id: WINE } }), ["eligible", 10]],
    [
      "their photos were rejected (the wine's page asks again, a scan does not)",
      invite({ wine: { id: WINE } }),
      "rejected",
    ],
    ["the status is not known yet", invite({ wine: { id: WINE } }), undefined],
    ["this flow already answered it", invite({ open: false }), undefined],
    [
      "this flow already answered it, for a wine that needs photos",
      invite({ wine: { id: WINE }, open: false }),
      "eligible",
    ],
  ] as const)("is not there when %s", (_, props, status) => {
    for (const variant of ["card", "compact"] as const)
      expect(
        draw(
          <ScanPhotoInvite {...props} variant={variant} />,
          status ? { status: status as never } : {},
        ),
      ).toBe("");
  });

  it("stays while photos are kept, whatever else, and shows them front first with their places", () => {
    const kept = [photo("c", "extra"), photo("a", "front")];
    const html = draw(<ScanPhotoInvite {...invite({ kept, open: false })} />);
    expect(html).toContain('data-state="kept"');
    expect(html).toContain("Your 2 photos are sent once the bottle is added.");
    expect(html.indexOf("blob:a")).toBeLessThan(html.indexOf("blob:c"));
    expect(html).toContain('alt="Your bottle photo: Front"');
    expect(html).toContain('alt="Your bottle photo: Extra view"');
    expect(html).toContain("Change photos");
    expect(html).toContain("Don’t send");
  });
});

describe("the compact invitation", () => {
  it("is the same compact block in its own words: one action and a labelled way to skip", () => {
    const html = draw(<ScanPhotoInvite {...invite()} variant="compact" />);
    expect(html).toContain('data-variant="compact"');
    expect(html).toContain("Make this bottle visible in CELLR");
    expect(html).toContain("Add photos");
    expect(html).toContain('aria-label="Skip bottle photos"');
    expect(html).toContain("Optional. One photo creates its digital CELLR bottle.");
    expect(html).not.toContain("One photo of the whole bottle is enough.");
    // the row's own controls: "Add photos" and the skip (the closed sheet's close button is not part of the row)
    const row = html.slice(0, html.indexOf("<dialog"));
    expect(row.match(/<button/g)).toHaveLength(2);
  });

  it("shows the reward still to be earned, and none for a new wine", () => {
    const known = draw(<ScanPhotoInvite {...invite({ wine: { id: WINE } })} variant="compact" />, {
      status: "eligible",
    });
    expect(known).toContain("+10 points");
    expect(draw(<ScanPhotoInvite {...invite()} variant="compact" />)).not.toContain("points");
  });

  it("says what is kept, and lets it be changed or not sent", () => {
    const html = draw(
      <ScanPhotoInvite {...invite({ kept: [photo("a", "front")] })} variant="compact" />,
    );
    expect(html).toContain("1 bottle photo is sent after adding");
    expect(html).toContain("Change");
    expect(html).toContain('aria-label="Don’t send the bottle photos"');
  });

  it("speaks Dutch", () => {
    const html = draw(<ScanPhotoInvite {...invite()} variant="compact" />, { locale: "nl" });
    expect(html).toContain("Maak deze fles zichtbaar in CELLR");
    expect(html).toContain("Foto&#x27;s toevoegen");
    expect(html).toContain('aria-label="Flesfoto&#x27;s overslaan"');
  });
});

describe("the three places of the picker", () => {
  const picker = (picked: PickedPhoto[], locale: "en" | "nl" = "en") =>
    draw(
      <PhotoPicker
        picked={picked}
        onPicked={() => undefined}
        onDrop={() => undefined}
        consent={false}
        onConsent={() => undefined}
      />,
      { locale },
    );
  const states = (html: string) =>
    [...html.matchAll(/data-slot="(\w+)" data-state="(\w+)"/g)].map((m) => `${m[1]}:${m[2]}`);

  it("starts with the front; the back and the extra view wait for it", () => {
    const html = picker([]);
    expect(states(html)).toEqual(["front:next", "back:locked", "extra:locked"]);
    expect(html).toContain('aria-label="Front: no photo yet"');
    expect(html).toContain('aria-label="Back: add the front first"');
    expect(html).toContain('aria-label="Extra view: add the front first"');
    expect(html).toContain("Take or choose the front photo");
    expect(html).toContain("One photo of the front is enough.");
    // ONE input for pictures, without `capture` as it stands (existing flows and tests find it as before); it is
    // opened by two plain actions, and "Take a photo" sets `capture` only for that one opening
    expect(html.match(/type="file"/g)).toHaveLength(1);
    expect(html).toContain('accept="image/*"');
    expect(html).not.toContain("capture=");
    expect(html).toContain('data-testid="bottle-photo-camera"');
    expect(html).toContain("Take a photo");
    expect(html).toContain('data-testid="bottle-photo-library"');
    expect(html).toContain("Choose from library");
    // the input is not a tab stop of its own: the two buttons are
    expect(html).toMatch(/<input[^>]*tabindex="-1"[^>]*aria-hidden="true"/i);
    // the live region is there before anything is said in it
    expect(html).toContain('role="status"');
  });

  it("offers the back next once there is a front, and names each photo by its place", () => {
    const html = picker([photo("a", "front")]);
    expect(states(html)).toEqual(["front:filled", "back:next", "extra:open"]);
    expect(html).toContain('alt="Your bottle photo: Front"');
    expect(html).toContain('aria-label="Remove this photo (Front)"');
    expect(html).toContain("Take or choose the back photo");
  });

  it("has no way to add a fourth", () => {
    const html = picker([photo("a", "front"), photo("b", "back"), photo("c", "extra")]);
    expect(states(html)).toEqual(["front:filled", "back:filled", "extra:filled"]);
    expect(html).not.toContain('type="file"');
    expect(html.match(/Remove this photo/g)).toHaveLength(3);
  });

  it("asks for the front again when it was taken out", () => {
    const html = picker([photo("b", "back")]);
    expect(states(html)).toEqual(["front:next", "back:filled", "extra:locked"]);
    expect(html).toContain("Add the front first: it is the one photo we need.");
  });

  it("gives photos from before places existed the first places, in order", () => {
    const html = picker([photo("x"), photo("y")]);
    expect(states(html)).toEqual(["front:filled", "back:filled", "extra:next"]);
    expect(html.indexOf("blob:x")).toBeLessThan(html.indexOf("blob:y"));
  });

  it("speaks Dutch", () => {
    const html = picker([photo("a", "front")], "nl");
    expect(html).toContain('alt="Je flesfoto: Voorkant"');
    expect(html).toContain('aria-label="Achterkant: nog geen foto"');
    expect(html).toContain("Maak of kies de foto van de achterkant");
    expect(html).toContain("Maak een foto");
    expect(html).toContain("Kies uit je foto&#x27;s");
  });
});

describe("what a send ended in, from what the server says now", () => {
  const state = (status: ContributionState["status"], mine?: ContributionState["mine"]) =>
    ({ wineId: WINE, status, points: 10, ...(mine ? { mine } : {}) }) satisfies ContributionState;
  const mine = { id: "0d2f6a1e-1b2c-4d3e-8f4a-5b6c7d8e9f0a", sentAt: "2026-12-02T10:00:00Z" };

  it("a try again after an upload that did arrive says SENT, with what that contribution earned", () => {
    expect(
      arrivedOutcome(state("submitted", { ...mine, points: 10, withdrawable: true }), true),
    ).toEqual({ state: "sent", result: { id: mine.id, points: 10, total: null } });
  });

  it("...and claims no points when that contribution earned none, whatever the ledger holds for the wine", () => {
    expect(
      arrivedOutcome(state("submitted", { ...mine, points: 0, withdrawable: true }), true),
    ).toEqual({ state: "sent", result: { id: mine.id, points: 0, total: null } });
  });

  it("...and none when the server cannot say which contribution it was (before its database step)", () => {
    expect(arrivedOutcome(state("submitted"), true)).toEqual({
      state: "sent",
      result: { id: "", points: 0, total: null },
    });
  });

  it("photos that were there before this page ever tried are simply not needed", () => {
    expect(arrivedOutcome(state("submitted"), false)).toEqual({ state: "not_needed" });
  });

  it("a published picture needs nothing, tried or not", () => {
    expect(arrivedOutcome(state("published"), true)).toEqual({ state: "not_needed" });
    expect(arrivedOutcome(state("published"), false)).toEqual({ state: "not_needed" });
  });

  it("anything else is not decided here: the photos are to be sent", () => {
    expect(arrivedOutcome(state("eligible"), true)).toBeNull();
    expect(arrivedOutcome(state("rejected"), true)).toBeNull();
    expect(arrivedOutcome(null, true)).toBeNull();
  });
});
