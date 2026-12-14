import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { VARIANTS, type Screen } from "../src/features/design/prototypes/variants";

/**
 * The screen prototypes of Redesign 2.0 (/design/prototypes), in Maison and Noir: how every variant looks, that each
 * passes the automated accessibility rules, and that what they promise to do works (a filter narrows the cellar and
 * is kept in the address, a place in a rack says which wine lies there, a scanned bottle lands in the cellar).
 * Everything they show is made up and lives in the page's memory: no account, no database, no AI call.
 *
 * The variants come from the prototypes' own list, so a variant that is added gets its pictures and its
 * accessibility check without a change here. The first prototypes (Phase 1c) keep their picture names; a Phase 1d
 * variant has its key in the name.
 *
 * A picture shows the design and not the review tools around it: the chooser, the notes button and the state
 * controls carry `data-prototype-chrome` and are taken out before the picture (and only for the picture: the
 * accessibility rules run on the whole page, tools included). On a phone the picture is the screen as it opens; on
 * a desktop it is the wide frame where the variant has a desktop design, and the phone-sized frame where it has not.
 */
const THEMES = [
  ["maison", "light"],
  ["noir", "dark"],
] as const;

const ALL = (Object.keys(VARIANTS) as Screen[]).flatMap((screen) =>
  VARIANTS[screen].map((variant) => ({ screen, variant })),
);

async function open(page: Page, screen: string, query = "") {
  await page.goto(`/design/prototypes/${screen}${query}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
}

const frame = (page: Page) => page.locator("[data-prototype]");

/** Takes the review tools out of the picture. An inline style, because the page's CSP refuses an added sheet. */
async function hideReviewTools(page: Page) {
  await page.evaluate(() => {
    for (const tool of document.querySelectorAll<HTMLElement>("[data-prototype-chrome]"))
      tool.style.display = "none";
  });
}

for (const [theme, scheme] of THEMES) {
  test.describe(theme, () => {
    test.use({ colorScheme: scheme });

    for (const { screen, variant } of ALL) {
      const id = variant.phase === "1c" ? screen : `${screen}-${variant.key}`;
      test(`${id} looks as it did and passes the accessibility rules`, async ({
        page,
        isMobile,
      }) => {
        const wide = !isMobile && variant.desktop === true;
        await open(page, screen, `?v=${variant.key}${wide ? "&d=desktop" : ""}`);
        await expect(frame(page)).toHaveAttribute("data-prototype", screen);
        await expect(frame(page)).toHaveAttribute("data-variant", variant.key);

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect
          .soft(
            results.violations.map(
              (v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
            ),
          )
          .toEqual([]);

        // nothing is wider than the screen: a page that scrolls sideways on a phone is broken
        if (isMobile) {
          const sideways = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect.soft(sideways, "the page scrolls sideways").toBeLessThanOrEqual(0);
        }

        await hideReviewTools(page);
        const name = `prototype-${id}-${theme}.png`;
        if (isMobile) await expect(page).toHaveScreenshot(name);
        else await expect(frame(page)).toHaveScreenshot(name);
      });
    }
  });
}

test.describe("on the narrowest phone (320 px)", () => {
  test.use({ viewport: { width: 320, height: 640 } });

  for (const { screen, variant } of ALL.filter((v) => v.variant.phase === "1d")) {
    test(`${screen}-${variant.key} does not scroll sideways`, async ({ page, isMobile }) => {
      test.skip(!isMobile, "a check of the phone layout");
      await open(page, screen, `?v=${variant.key}`);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(sideways).toBeLessThanOrEqual(0);
    });
  }
});

test.describe("what the first prototypes (Phase 1c) do", () => {
  test("a type filter narrows the cellar and says how many are left", async ({ page }) => {
    await open(page, "cellar", "?v=1c");
    await page.getByRole("button", { name: /^Wit/ }).click();
    await expect(page.getByText("3 van 12 wijnen")).toBeVisible();
    await expect(frame(page).getByRole("link", { name: /Chablis/ })).toBeVisible();
    await expect(frame(page).getByRole("link", { name: /Grand Vin/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Alle types" }).click();
    await expect(page.getByText("3 van 12 wijnen")).toHaveCount(0);
  });

  test("the cellar shows its racks, and a place says which wine lies there", async ({ page }) => {
    await open(page, "cellar", "?v=1c");
    await page.getByRole("radio", { name: "Rekken" }).click();
    await expect(page.getByText("19 van 24 plekken")).toBeVisible();
    const place = page.getByRole("button", { name: /^Rij 1, plek 2:/ }).first();
    await place.click();
    await expect(place).toHaveAttribute("aria-pressed", "true");
  });

  test("a bottle opened on the wine page is one less on Home", async ({ page }) => {
    await open(page, "cellar", "?v=1c");
    await frame(page)
      .getByRole("link", { name: /Grand Vin/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/design\/prototypes\/wine\?w=/);
    await page.goto(`${page.url()}&v=1c`);
    await page.getByRole("button", { name: "Open een fles" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Open 1 fles" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // through the prototype's own tab bar: a reload would bring the first state back
    await page
      .getByRole("navigation", { name: "Hoofdmenu (prototype)" })
      .getByRole("link", { name: "Home" })
      .click();
    await expect(page).toHaveURL(/\/design\/prototypes\/home/);
    // Home opens on its Phase 1d variant: the two phases share one cellar
    await expect(
      page.getByRole("link", { name: /Je kelder in cijfers: 40 flessen/ }),
    ).toBeVisible();
  });

  test("the sommelier answers with a card and says the answer was written in advance", async ({
    page,
  }) => {
    await open(page, "sommelier", "?v=1c");
    await page.getByRole("button", { name: /Wat past bij stoofvlees/ }).click();
    await expect(page.getByText(/vooraf geschreven, geen\s+AI-aanroep/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Open deze fles" })).toBeVisible();
  });

  test("a scanned bottle is checked, added, and counted", async ({ page }) => {
    await open(page, "scan", "?v=1c");
    await page.getByRole("button", { name: "Maak een foto van het etiket" }).click();
    await expect(page.getByText("Gelezen van het etiket").first()).toBeVisible();
    await page.getByRole("button", { name: "Toevoegen aan kelder" }).click();
    await expect(page.getByRole("heading", { name: "Toegevoegd" })).toBeVisible();
    await expect(page.getByText(/Je kelder telt nu/)).toContainText("43");
  });

  test("a chart in Insights shows the wines behind a choice", async ({ page }) => {
    await open(page, "insights", "?v=1c");
    await page.getByRole("button", { name: /Over hoogtepunt/ }).click();
    await expect(frame(page).getByRole("link", { name: /Sauternes/ })).toBeVisible();
  });
});

test.describe("what the Phase 1d variants do", () => {
  test("cellar: search is there at once, a filter is kept in the address and the search text is not", async ({
    page,
  }) => {
    await open(page, "cellar");
    const search = page.getByRole("searchbox", { name: "Zoek in je kelder" });
    await expect(search).toBeVisible();

    await page
      .getByRole("group", { name: "Type wijn" })
      .getByRole("button", { name: /^Wit/ })
      .click();
    await expect(page).toHaveURL(/[?&]type=white/);
    await expect(frame(page).getByRole("link", { name: /Chablis/ })).toBeVisible();
    await expect(frame(page).getByRole("link", { name: /Grand Vin/ })).toHaveCount(0);

    await search.fill("Chablis");
    await expect(frame(page).getByRole("link", { name: /Riesling/ })).toHaveCount(0);
    expect(page.url()).not.toContain("Chablis");

    // into a wine and back: the filtered cellar is still there
    await search.fill("");
    await frame(page)
      .getByRole("link", { name: /Chablis/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/design\/prototypes\/wine/);
    await page.goBack();
    await expect(page).toHaveURL(/[?&]type=white/);
    await expect(frame(page).getByRole("link", { name: /Grand Vin/ })).toHaveCount(0);
  });

  test("cellar: the shelf opens a quick look of the bottle", async ({ page }) => {
    await open(page, "cellar", "?v=b");
    await frame(page)
      .getByRole("button", { name: /Grand Vin/ })
      .first()
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("link", { name: "Bekijk wijn" })).toBeVisible();
  });

  for (const style of ["a", "b", "c"]) {
    test(`racks ${style}: a place says which wine lies there, and the arrow keys move along the rack`, async ({
      page,
    }) => {
      await open(page, "racks", `?v=${style}`);
      await expect(page.getByText("19 van 24 plekken")).toBeVisible();
      const rack = page.locator('[data-rack="Rek A"]');
      const place = rack.getByRole("button", { name: /^Rij 1, plek 2:/ });
      await place.click();
      await expect(place).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("rack-detail")).toContainText(/Rek A/);

      await place.focus();
      await page.keyboard.press("ArrowRight");
      await expect(rack.getByRole("button", { name: /^Rij 1, plek 3:/ })).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(rack.getByRole("button", { name: /^Rij 2, plek 3:/ })).toBeFocused();

      // drinking readiness is an overlay: not a mark of it shows until it is switched on
      const overlay = page.getByRole("switch", { name: "Drinkrijpheid tonen" });
      await expect(rack.locator("[data-stage]")).toHaveCount(0);
      await overlay.click();
      await expect(overlay).toHaveAttribute("aria-checked", "true");
      await expect(page.getByRole("list", { name: "Legenda drinkrijpheid" })).toBeVisible();
      await expect(rack.locator("[data-stage]")).toHaveCount(19);
    });
  }

  test("wine: the anchors lead to a part of the page", async ({ page }) => {
    await open(page, "wine");
    const nav = page.getByRole("navigation", { name: "Onderdelen van deze pagina" });
    await nav.getByRole("button", { name: "In je kelder" }).click();
    await expect(page.locator("#s-cellar")).toBeInViewport();
  });

  test("wine: the actions sit under the facts, and one floating button appears only once they are out of view", async ({
    page,
  }) => {
    await open(page, "wine");
    const actions = page.getByRole("group", { name: "Acties" });
    await expect(actions.getByRole("button", { name: "Fles openen" })).toBeVisible();
    await expect(actions.getByRole("link", { name: "Verplaatsen" })).toBeVisible();
    await expect(actions.getByRole("button", { name: "Bewerken" })).toBeVisible();
    const floating = page.locator("[data-floating-action]");
    await expect(floating).toHaveCount(0);

    await page
      .getByRole("navigation", { name: "Onderdelen van deze pagina" })
      .getByRole("button", { name: "Geschiedenis" })
      .click();
    await expect(floating).toBeVisible();
    // and it never lies over the row of anchors
    const row = await page
      .getByRole("navigation", { name: "Onderdelen van deze pagina" })
      .boundingBox();
    const button = await floating.boundingBox();
    expect(button!.y).toBeGreaterThan(row!.y + row!.height);
  });

  test("cellar: a card says the rating in stars out of five and the stage in the app's own words", async ({
    page,
  }) => {
    await open(page, "cellar");
    await expect(
      frame(page)
        .getByLabel(/^Jouw waardering: \d,\d van de 5 sterren$/)
        .first(),
    ).toBeVisible();
    await expect(frame(page).getByText("Binnenkort drinken").first()).toBeVisible();
    await expect(frame(page).getByText("Over hoogtepunt")).toHaveCount(0);
  });

  test("cellar: the shelf never cuts a house's name in the middle of a word", async ({ page }) => {
    await open(page, "cellar", "?v=b");
    await expect(frame(page).getByText("De Lange Akker", { exact: true })).toBeVisible();
    await expect(frame(page).getByText(/^nge Akker$/i)).toHaveCount(0);
  });

  test("wine: the tabs show one part at a time", async ({ page }) => {
    await open(page, "wine", "?v=b");
    const tabs = page.getByRole("tablist", { name: "Onderdelen van deze pagina" });
    await tabs.getByRole("tab", { name: "In je kelder" }).click();
    await expect(tabs.getByRole("tab", { name: "In je kelder" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(page.getByRole("tabpanel")).toContainText("Rek A");
  });

  test("home: what asks for attention opens the cellar on those wines", async ({
    page,
    isMobile,
  }) => {
    await open(page, "home", isMobile ? "" : "?d=desktop");
    await expect(page.getByRole("heading", { name: /Goedenavond/ })).toBeVisible();
    await frame(page)
      .getByRole("link", { name: /moet je binnenkort drinken/ })
      .click();
    await expect(page).toHaveURL(/\/design\/prototypes\/cellar\?phase=fading/);
    await expect(frame(page).getByRole("link", { name: /Sauternes/ })).toBeVisible();
    await expect(frame(page).getByRole("link", { name: /Grand Vin/ })).toHaveCount(0);
  });

  test("sommelier: an answer has a pick, a reason that opens, and says it was written in advance", async ({
    page,
  }) => {
    await open(page, "sommelier");
    await page.getByRole("button", { name: /Wat past bij stoofvlees/ }).click();
    const answer = page.getByRole("article", { name: "Antwoord van de sommelier" });
    await expect(answer.getByText(/vooraf geschreven, geen\s+AI-aanroep/)).toBeVisible();
    await expect(answer.getByRole("link", { name: /Neem deze fles/ })).toBeVisible();
    await answer.getByRole("button", { name: "Waarom deze keuze" }).click();
    await expect(answer.getByText(/Zekerheid:/)).toBeVisible();
    // nothing the real answer does not carry: no score, no percentage
    await expect(answer.getByText(/\d+\s?%/)).toHaveCount(0);
  });

  test("insights: a part of the ring leads to the cellar with that filter", async ({ page }) => {
    await open(page, "insights");
    await page.getByRole("button", { name: /^Wit/ }).click();
    await page.getByRole("link", { name: /Bekijk in je kelder/ }).click();
    await expect(page).toHaveURL(/\/design\/prototypes\/cellar\?type=white/);
  });

  test("insights: a month without data is unknown, not zero", async ({ page }) => {
    await open(page, "insights");
    const months = page.getByRole("group", { name: "Geopende flessen per maand" });
    await expect(months.getByRole("button", { name: "September: geen gegevens" })).toBeVisible();
    await expect(months.getByRole("button", { name: "November: 0 flessen" })).toBeVisible();
  });

  for (const variant of ["a", "b"]) {
    test(`scan ${variant}: a photo is read, checked, added and counted`, async ({ page }) => {
      await open(page, "scan", `?v=${variant}`);
      await page.getByRole("button", { name: "Maak een foto van het etiket" }).click();
      await expect(page.getByLabel("Naam")).toHaveValue(/Les Granits/);
      // what was read is checked against the photo itself, which is on the screen beside it
      await expect(page.getByRole("img", { name: "Je foto van het etiket" })).toBeVisible();
      await page.getByRole("button", { name: "1 fles toevoegen" }).click();
      await expect(page.getByRole("heading", { name: "Toegevoegd" })).toBeVisible();
      await expect(frame(page)).toContainText("42");
    });
  }

  test("scan: without camera permission the page says so and the other ways in stay", async ({
    page,
  }) => {
    await open(page, "scan");
    await page.getByRole("button", { name: "Geweigerd" }).click();
    await expect(frame(page).getByText("CELLR mag de camera niet gebruiken.")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Kies een foto uit je bibliotheek" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Zelf invullen zonder foto" })).toBeVisible();
  });

  test("scan: a wine typed in by hand shows no photo, because none was taken", async ({ page }) => {
    await open(page, "scan");
    await page.getByRole("button", { name: "Zelf invullen zonder foto" }).click();
    await expect(page.getByLabel("Naam")).toBeVisible();
    await expect(frame(page).getByText("Zelf ingevuld")).toBeVisible();
    await expect(page.getByRole("img", { name: "Je foto van het etiket" })).toHaveCount(0);
  });

  test("several bottles: four photos, each approved, land in the cellar as one batch", async ({
    page,
  }) => {
    await open(page, "bulk");
    const shutter = page.getByRole("button", { name: "Maak een foto van het volgende etiket" });
    for (let i = 0; i < 4; i++) await shutter.click();
    await expect(page.getByText("4 van 4 gelezen")).toBeVisible();
    // the button of the design, not the reviewer's state control of the same name
    await frame(page)
      .locator("button:not([aria-pressed])", { hasText: /^Controleren$/ })
      .click();
    await expect(page.getByText("Geen jaargang gelezen")).toBeVisible();
    // every row shows the photo it asks about
    for (const n of [1, 2, 3, 4])
      await expect(frame(page).getByRole("img", { name: `Foto ${n}`, exact: true })).toBeVisible();
    await page.getByLabel("Jaargang").fill("2021");
    for (const n of [1, 2, 3, 4])
      await page.getByRole("button", { name: `Foto ${n} klopt` }).click();
    await page.getByRole("button", { name: /gecontroleerde flessen toevoegen/ }).click();
    await expect(page.getByRole("heading", { name: "In je kelder" })).toBeVisible();
    await expect(frame(page)).toContainText("uit één batch");
  });
});
