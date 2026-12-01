import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ContributionState } from "@cellr/domain";
import { contributionKey, PhotoPicker, type PickedPhoto } from "@/features/cellar/bottle-photo";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { ScanPhotoInvite } from "./photo-invite";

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
    expect(html).toContain("One photo of the whole bottle is enough.");
    expect(html).toContain("Take bottle photos");
    expect(html).toContain("Maybe later");
    // a new wine has no status yet: no points are promised
    expect(html).not.toContain("points");
  });

  it("is there for a wine of theirs that still needs photos, with the reward still to be earned", () => {
    const html = draw(<ScanPhotoInvite {...invite({ wine: { id: WINE } })} />, {
      status: "eligible",
    });
    expect(html).toContain("Take bottle photos");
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
  it("is one row: a line, one action and a labelled way to skip; no drawing, no second paragraph", () => {
    const html = draw(<ScanPhotoInvite {...invite()} variant="compact" />);
    expect(html).toContain('data-variant="compact"');
    expect(html).toContain("Make this bottle visible in CELLR");
    expect(html).toContain("Add photos");
    expect(html).toContain('aria-label="Skip bottle photos"');
    expect(html).not.toContain("One photo of the whole bottle is enough.");
    expect(html).not.toContain("bg-hero");
    // the row's own controls: "Add photos" and the skip (the closed sheet's close button is not part of the row)
    const row = html.slice(0, html.indexOf("<dialog"));
    expect(row.match(/<button/g)).toHaveLength(2);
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
    // one input for pictures, without `capture`: the phone offers the camera and the library
    expect(html.match(/type="file"/g)).toHaveLength(1);
    expect(html).toContain('accept="image/*"');
    expect(html).not.toContain("capture=");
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
  });
});
