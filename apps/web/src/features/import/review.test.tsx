import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EarlierImport, ImportOutcome, WijnkelderBackup } from "@cellr/domain";
import { api, bindClientHousehold } from "@/lib/api";
import en from "../../../messages/en.json";
import nl from "../../../messages/nl.json";
import { Done, Review } from "./import-screen";
import { reviewBackup, sendImport } from "./review";

/** An invented backup: three bottles of one wine and two of another, and one that was opened. */
const BACKUP = {
  app: "wijnkelder",
  flessen: [
    {
      id: "a",
      naam: "Cuvée Fictief",
      producent: "Domaine Verzonnen",
      kleur: "rood",
      jaargang: 2019,
      aantal: 3,
    },
    { id: "b", naam: "Blanc Bedacht", producent: "Domaine Verzonnen", kleur: "wit", aantal: 2 },
  ],
  notities: [],
  historie: [{ type: "gedronken", flesId: "a", aantal: 1, datum: "2025-03-01" }],
} as unknown as WijnkelderBackup;

const REPORT: ImportOutcome["report"] = {
  scoreScale: null,
  counts: {
    wines: 2,
    bottlesInCellar: 5,
    bottlesOpened: 1,
    units: 0,
    tastings: 0,
    favorites: 0,
    unplaced: 5,
  },
  warnings: [],
  skipped: [],
};
const HOME = "6f1c2f5e-0c7a-4d43-9a54-1b2c3d4e5f60";
const AWAY = "0a8f7c1e-2b3d-4e5f-8a9b-0c1d2e3f4a5b";

/** A server with `items` in the cellar; `active` is the household it writes into. */
function server(items: unknown[], active = HOME) {
  const world = { active, writes: 0 };
  const answer = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetched = vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === "GET") return answer(200, { items });
    const meant = (init.headers as Record<string, string>)["x-cellr-household"];
    if (meant && meant !== world.active)
      return answer(409, { error: { code: "HOUSEHOLD_CHANGED", message: "", retryable: false } });
    const { dryRun } = JSON.parse(String(init.body)) as { dryRun: boolean };
    if (!dryRun) world.writes += 1;
    return answer(200, {
      committed: !dryRun,
      report: REPORT,
      written: null,
      once: { earlier: null, replayed: false },
    });
  });
  vi.stubGlobal("fetch", fetched);
  return { world, fetched };
}
afterEach(() => vi.unstubAllGlobals());

describe("what is known of a chosen backup", () => {
  it("counts its bottles that stand in the cellar already, also when the server knows of no import", async () => {
    server([
      { producer: "DOMAINE VERZONNEN", wineName: "Cuvee fictief", year: 2019, count: 5 },
      { producer: "Domaine Verzonnen", wineName: "Blanc Bedacht", year: 2020, count: 2 },
    ]);
    expect(await reviewBackup(BACKUP)).toMatchObject({
      outcome: { once: { earlier: null } },
      here: { already: 3, of: 5 },
    });
  });

  it("finds none in an empty cellar, and asks nothing for a file without bottles to place", async () => {
    server([]);
    expect((await reviewBackup(BACKUP)).here).toEqual({ already: 0, of: 5 });
    const { fetched } = server([]);
    expect((await reviewBackup({ ...BACKUP, flessen: [] })).here).toEqual({ already: 0, of: 0 });
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("does not say all is well when the cellar could not be read", async () => {
    const { fetched } = server([]);
    const known = fetched.getMockImplementation()!;
    fetched.mockImplementation(async (url, init) => {
      if (init.method === "GET") throw new TypeError("offline");
      return known(url, init);
    });
    await expect(reviewBackup(BACKUP)).rejects.toMatchObject({ code: "NETWORK" });
  });
});

describe("the household a review was made for", () => {
  it("a second try after a switch in another tab is refused, never brought into the other one", async () => {
    const { world } = server([]);
    let shown = HOME;
    const unbind = bindClientHousehold(
      () => shown,
      () => (shown = world.active), // the page reads the household again and shows the other one
    );
    const { household } = await reviewBackup(BACKUP);
    expect(household).toBe(HOME);
    world.active = AWAY;
    for (let tries = 0; tries < 2; tries += 1)
      await expect(sendImport({ backup: BACKUP, dryRun: false }, household)).rejects.toMatchObject({
        code: "HOUSEHOLD_CHANGED",
      });
    expect(shown).toBe(AWAY);
    expect(world.writes).toBe(0);
    // any other write goes where the page is now
    await api.post("/import/wijnkelder", { backup: BACKUP, dryRun: false });
    expect(world.writes).toBe(1);
    unbind();
  });
});

describe("the review", () => {
  const EARLIER: EarlierImport = {
    key: HOME,
    at: "2026-12-24T10:00:00.000Z",
    mine: true,
    counts: { units: 0, wines: 2, bottles: 5, opened: 1, tastings: 0, favorites: 0 },
  };
  const draw = (
    over: Partial<React.ComponentProps<typeof Review>> = {},
    [locale, messages]: ["en", typeof en] | ["nl", typeof nl] = ["en", en],
  ) =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Amsterdam">
        <Review
          report={REPORT}
          once={{ earlier: null, replayed: false }}
          here={{ already: 0, of: 5 }}
          again={false}
          onAgain={() => {}}
          file="backup.json"
          busy={false}
          error={null}
          onScale={() => {}}
          onConfirm={() => {}}
          onBack={() => {}}
          {...over}
        />
      </NextIntlClientProvider>,
    );
  /** Whether "Bring it all over" can be pressed. */
  const goes = (html: string) =>
    !/<button[^>]*\sdisabled=""[^>]*>[^]*?Bring it all over/.test(html);
  const SAFE = en.import.safeAgain;
  const ONCE = en.import.onlyOnce;

  it("nothing of it here: it may go, and trying again is safe", () => {
    const html = draw();
    expect(html).toContain(SAFE);
    expect(html).not.toContain(en.import.here.title);
    expect(goes(html)).toBe(true);
  });

  it("brought over before the server kept imports: it warns, and waits for the tick", () => {
    const here = { already: 4, of: 5 };
    const html = draw({ here });
    expect(html).toContain(en.import.here.title);
    expect(html).toContain(
      "4 bottles out of the 5 bottles in this file are already in your cellar.",
    );
    expect(html).not.toContain(SAFE);
    expect(goes(html)).toBe(false);
    expect(goes(draw({ here, again: true }))).toBe(true);
    expect(draw({ here: { already: 1, of: 5 } }, ["nl", nl])).toContain(
      "1 fles van de 5 flessen in dit bestand staat al in je kelder.",
    );
  });

  it("an import the server knows is what is told, not the bottles as well", () => {
    const html = draw({ once: { earlier: EARLIER, replayed: false }, here: { already: 5, of: 5 } });
    expect(html).toContain(en.import.earlier.title);
    expect(html).not.toContain(en.import.here.title);
    expect(goes(html)).toBe(false);
  });

  it("a server that keeps no imports always says to do it once", () => {
    expect(draw({ once: null })).toContain(ONCE);
    expect(draw({ once: null, here: { already: 5, of: 5 } })).toContain(ONCE);
  });
});

describe("the result", () => {
  const draw = (
    over: Partial<ImportOutcome>,
    [locale, messages]: ["en", typeof en] | ["nl", typeof nl] = ["en", en],
  ) =>
    renderToStaticMarkup(
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Europe/Amsterdam">
        <Done outcome={{ committed: true, report: REPORT, written: null, ...over }} />
      </NextIntlClientProvider>,
    );

  it("says which wines of the shared catalogue became a copy of their own, and only when there are any", () => {
    expect(draw({ ownCopies: 1 })).toContain("1 wine came in as a copy of your own");
    expect(draw({ ownCopies: 3 }, ["nl", nl])).toContain(
      "3 wijnen kwamen binnen als eigen exemplaar",
    );
    for (const none of [{}, { ownCopies: 0 }]) expect(draw(none)).not.toContain("copy of your own");
  });
});
