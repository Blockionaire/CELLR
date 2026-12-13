import { expect, test, type Page } from "@playwright/test";
import { aiWindow, apiClient, arrive, audit } from "./helpers";
import { makeBottlePng, makeRealisticBottlePng, publishArt, webkitFriendly } from "./hero-art";

const shot = (name: string) => `test-results/shots/${name}.png`;
const project = () => test.info().project.name;
type Call = Awaited<ReturnType<typeof apiClient>>["call"];

const THIS_YEAR = new Date().getFullYear();

/**
 * Home with bottles to open (Redesign 2.0 phase 2c). Three wines have a window of their own (the AI's, for this very
 * wine). The list "Time to open" names them by urgency: past its window, then near its end, then in the middle of
 * it. Tonight's bottle is a suggestion, which is another order: at its best first, then the one to drink soon, and
 * never the one past its window. Two more wines have only the rough rule or no year: those are never put forward.
 * The windows are chosen so the phase is the same on every day of the year.
 */
const WINES = [
  {
    name: "Old Claret",
    year: THIS_YEAR - 18,
    quantity: 1,
    window: [THIS_YEAR - 15, THIS_YEAR - 6],
  }, // past
  {
    name: "Late Claret",
    year: THIS_YEAR - 10,
    quantity: 3,
    window: [THIS_YEAR - 8, THIS_YEAR + 1],
  }, // drink soon
  {
    name: "Prime Claret",
    year: THIS_YEAR - 6,
    quantity: 2,
    window: [THIS_YEAR - 4, THIS_YEAR + 6],
  }, // at its best
  { name: "Rough Old", year: THIS_YEAR - 18, quantity: 1, window: null }, // only the rough rule: unsure
  { name: "Plain Blend", year: null, quantity: 1, window: null }, // non-vintage: no window
] as const;

async function furnish(call: Call, householdId: string) {
  const fridge = (
    await call("post", "/storage", { label: "Fridge", kind: "fridge", rows: 4, cols: 5 }, 201)
  ).body as { id: string };
  for (const { name, year, quantity, window } of WINES) {
    const w = (
      await call(
        "post",
        "/wines",
        { producer: "Château Test", name, type: "red", countryCode: "FR", region: "Bordeaux" },
        201,
      )
    ).body as { id: string };
    await call("post", "/bottles", { wineId: w.id, year, quantity, locationId: fridge.id }, 201);
    if (window) await aiWindow(householdId, name, window[0], window[1]);
  }
}

const hero = (page: Page) => page.getByTestId("tonight-hero");
const other = (page: Page) => page.getByRole("button", { name: "Show another bottle for tonight" });

test.describe("Home with a bottle for tonight", () => {
  test("a bottle at its best is put forward with its reason, and leads to its page", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "pick");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");

    await expect(hero(page).getByRole("heading", { name: "Prime Claret" })).toBeVisible();
    const why = page.getByTestId("tonight-why");
    // The reason is the cellar's own: where the wine is in its own window, that window, and how many are left.
    await expect(why).toContainText("At its best");
    await expect(why).toContainText(`${THIS_YEAR - 4}–${THIS_YEAR + 6}`);
    await expect(why).toContainText("You have 2.");
    // Nothing on the page is wider than the page (the bottle stands above the card, not beside the screen).
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: shot(`home-pick-${project()}`), fullPage: true });

    await hero(page).getByRole("link", { name: "View bottle" }).click();
    await expect(page).toHaveURL(/\/cellar\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Prime Claret" }).first()).toBeVisible();
  });

  test("Something else walks through the suggestions and comes back round; a wine past its window is not one", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "pickother");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");

    // The list beside (or under) tonight keeps the order of urgency, each wine with its own phase in words; never a
    // wine with only a rough guess. What "past its best" means is said once, honestly.
    const best = page.getByRole("region", { name: "Time to open" });
    await expect(best.getByRole("link")).toHaveText(["Old Claret", "Late Claret", "Prime Claret"]);
    await expect(page.getByRole("link", { name: "Rough Old" })).toHaveCount(1); // only under "Recently added"
    await expect(best.getByText("Past its best", { exact: true })).toBeVisible();
    await expect(best.getByText("Drink soon")).toBeVisible();
    await expect(best.getByText("At its best")).toBeVisible();
    await expect(best.getByTestId("past-note")).toHaveText(
      "Past its best is an estimate. Such a bottle can still surprise: open it soon.",
    );

    // Tonight starts with the wine at its best.
    await expect(hero(page).getByRole("heading", { name: "Prime Claret" })).toBeVisible();
    const first = await hero(page).getAttribute("data-pick");
    await other(page).click();
    await expect(hero(page).getByRole("heading", { name: "Late Claret" })).toBeVisible();
    await expect(page.getByTestId("tonight-why")).toContainText("Drink soon");
    await expect(page.getByTestId("tonight-why")).toContainText("You have 3.");
    expect(await hero(page).getAttribute("data-pick")).not.toBe(first);
    // The words that change are announced; the button stays where the finger is.
    await expect(hero(page).locator("[aria-live=polite]")).toContainText("Late Claret");
    await expect(other(page)).toBeFocused();

    // Two suggestions, so the next one is the first again: the wine past its window never comes by.
    await other(page).press("Enter");
    await expect(hero(page).getByRole("heading", { name: "Prime Claret" })).toBeVisible();
    await expect(page.getByTestId("tonight-why")).toContainText("At its best");
    expect(await hero(page).getAttribute("data-pick")).toBe(first);
    await expect(hero(page).getByText("Old Claret")).toHaveCount(0);

    // The bottle in the list leads to its wine.
    await best.getByRole("link", { name: "Prime Claret" }).click();
    await expect(page).toHaveURL(/\/cellar\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Prime Claret" }).first()).toBeVisible();
  });

  test("choosing by what is on the table, and the numbers, are one tap away", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "pickways");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");

    // 8 bottles of 5 wines; nothing was priced, so no amount is shown (never a made-up one).
    await expect(page.getByTestId("home-summary")).toHaveText(/^8 bottles · 5 wines$/);
    // The figures are the way into Insights, and the line says so in a word.
    const figures = page.getByRole("link", { name: /8 bottles · 5 wines\s*Insights/ });
    await expect(figures.getByText("Insights", { exact: true })).toBeVisible();
    await figures.click();
    await expect(page).toHaveURL(/\/insights$/);

    await page.goto("/");
    // The way into food pairing says what it does in full, and what for.
    const pairing = hero(page).getByRole("link", { name: "Help me choose, with your meal" });
    await expect(pairing.getByText("Help me choose", { exact: true })).toBeVisible();
    expect(
      await page.getByTestId("tonight-hint").evaluate((el) => el.scrollWidth <= el.clientWidth),
      "the hint is not cut off",
    ).toBe(true);
    await pairing.click();
    await expect(page).toHaveURL(/\/tonight$/);
    await expect(page.getByRole("button", { name: "Steak tonight" })).toBeVisible();
  });

  test("dark glass is lit in Noir only, and the page is accessible in both themes", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "picklit");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");
    await expect(hero(page).getByRole("heading", { name: "Prime Claret" })).toBeVisible();

    const halo = page
      .getByRole("region", { name: "Time to open" })
      .getByTestId("bottle-halo")
      .first();
    const light = () =>
      halo.evaluate((el) => {
        // the halo's own colour, as the browser resolves the token in this theme
        const probe = document.createElement("span");
        probe.style.color = "var(--bottle-halo)";
        el.append(probe);
        const colour = getComputedStyle(probe).color;
        probe.remove();
        return colour;
      });
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      if (scheme === "light") expect(await light()).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
      else expect(await light()).toMatch(/rgba\(255, 226, 178, 0\.2\)/);
      await page.waitForTimeout(900);
      await expect.poll(() => audit(page)).toEqual([]);
      // also with another bottle put forward
      await other(page).click();
      await page.waitForTimeout(500);
      await expect.poll(() => audit(page)).toEqual([]);
      await page.screenshot({ path: shot(`home-pick-${scheme}-${project()}`), fullPage: true });
    }
  });

  test("a row of four bottles to open never makes the page wider than the screen", async ({
    page,
    request,
  }) => {
    const { email, householdId } = await arrive(page, "pickwide");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    // a fourth wine to open, early in the best of its window: the list wraps to a second row on a wide screen
    const w = (
      await call(
        "post",
        "/wines",
        {
          producer: "Château Test",
          name: "Steady Claret",
          type: "red",
          countryCode: "FR",
          region: "Bordeaux",
        },
        201,
      )
    ).body as { id: string };
    await call("post", "/bottles", { wineId: w.id, year: THIS_YEAR - 5, quantity: 1 }, 201);
    await aiWindow(householdId, "Steady Claret", THIS_YEAR - 3, THIS_YEAR + 9);

    const sizes =
      project() === "phone"
        ? [
            { width: 390, height: 844 },
            { width: 844, height: 390 },
          ]
        : [
            { width: 768, height: 1024 },
            { width: 1024, height: 768 },
            { width: 1280, height: 800 },
            { width: 1440, height: 900 },
          ];
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.goto("/");
      const best = page.getByRole("region", { name: "Time to open" });
      await expect(best.getByRole("link")).toHaveText([
        "Old Claret",
        "Late Claret",
        "Prime Claret",
        "Steady Claret",
      ]);
      const widths = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth,
        screen: document.documentElement.clientWidth,
      }));
      expect(widths.page, `at ${size.width}px`).toBeLessThanOrEqual(widths.screen);
      // every bottle of the list can be reached: in view, or by scrolling the row
      await best.getByRole("link", { name: "Steady Claret" }).scrollIntoViewIfNeeded();
      await expect(best.getByRole("link", { name: "Steady Claret" })).toBeInViewport();
    }
  });

  test("with reduced motion the bottle changes at once", async ({ page, request }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { email, householdId } = await arrive(page, "pickstill");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    await page.goto("/");
    await other(page).click();
    await expect(hero(page).getByRole("heading", { name: "Late Claret" })).toBeVisible();
    const running = await hero(page).evaluate((el) =>
      el
        .getAnimations({ subtree: true })
        .filter(
          (a) => a.playState === "running" && Number(a.effect?.getTiming().duration ?? 0) > 50,
        )
        .map((a) => (a as CSSAnimation).animationName ?? "transition"),
    );
    expect(running).toEqual([]);
  });

  /**
   * The hard cases together: a name and a producer far longer than the hero is wide, a short one beside them (so the
   * hero's height is put to the test), dark glass and light glass as finished pictures in two bottle shapes, and
   * a wine with no picture at all (its drawn bottle). All three are at their best, so all three are suggestions.
   */
  const LONG = {
    producer: "Domaine de la Romanée-Saint-Vivant et Héritiers du Marquis de Laguiche",
    name: "Chassagne-Montrachet Premier Cru Les Grandes Ruchottes Vieilles Vignes",
  };
  async function furnishHard(page: Page, call: Call, householdId: string) {
    const wines = [
      { ...LONG, type: "red", year: THIS_YEAR - 6, window: [THIS_YEAR - 4, THIS_YEAR + 6] },
      {
        producer: "Trimbach",
        name: "Riesling",
        type: "white",
        year: THIS_YEAR - 5,
        window: [THIS_YEAR - 3, THIS_YEAR + 8],
      },
      {
        producer: "Champagne Test",
        name: "Blanc de Blancs Extra Brut",
        type: "sparkling",
        year: THIS_YEAR - 7,
        window: [THIS_YEAR - 5, THIS_YEAR + 7],
      },
    ] as const;
    const ids: Record<string, string> = {};
    for (const w of wines) {
      const made = (
        await call(
          "post",
          "/wines",
          {
            producer: w.producer,
            name: w.name,
            type: w.type,
            countryCode: "FR",
            region: "Bourgogne",
          },
          201,
        )
      ).body as { id: string };
      ids[w.name] = made.id;
      await call("post", "/bottles", { wineId: made.id, year: w.year, quantity: 2 }, 201);
      await aiWindow(householdId, w.name, w.window[0], w.window[1]);
    }
    // dark glass in a Burgundy shape for the long name, light glass in a flute for the short one
    await publishArt(ids[LONG.name]!, await makeRealisticBottlePng(page, "burgundy"));
    await publishArt(ids["Riesling"]!, await makeBottlePng(page, "#d8cf9a", "#f4eedd"));
  }

  type Box = { x: number; y: number; width: number; height: number };
  const overlap = (a: Box, b: Box) =>
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1;
  const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;

  test("long names, light and dark glass, three bottle shapes: whole and in its place from 320 px wide", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await webkitFriendly(page);
    const { email, householdId } = await arrive(page, "pickhard");
    const { call } = await apiClient(request, email);
    await furnishHard(page, call, householdId);

    const sizes =
      project() === "phone"
        ? [
            { width: 320, height: 568 },
            { width: 360, height: 640 },
            { width: 390, height: 664 },
          ]
        : [
            { width: 768, height: 1024 },
            { width: 1280, height: 800 },
          ];
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.goto("/");
      const at = `at ${size.width}px`;
      // every suggestion in turn: the long name, the short one, the one without a picture
      for (let turn = 0; turn < 3; turn++) {
        const title = hero(page).getByRole("heading", { level: 2 });
        await expect(title).toBeVisible();
        await page.waitForTimeout(500); // the bottle is set down
        const name = (await title.textContent())!;
        const where = `${name} ${at}`;
        const widths = await page.evaluate(() => ({
          page: document.documentElement.scrollWidth,
          screen: document.documentElement.clientWidth,
        }));
        expect(widths.page, where).toBeLessThanOrEqual(widths.screen);

        // the name takes three lines at most, the producer one; neither runs under the bottle
        const lines = await title.evaluate(
          (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
        );
        expect(lines, where).toBeLessThanOrEqual(3.05);
        const bottle = await box(page, "tonight-bottle");
        const titleBox = (await title.boundingBox())!;
        expect(overlap(titleBox, bottle), `the name under the bottle, ${where}`).toBe(false);
        expect(titleBox.x + titleBox.width, where).toBeLessThanOrEqual(bottle.x + 1);

        // what can be done is whole, on the card, and clear of the bottle
        const card = (await hero(page).locator("> div").boundingBox())!;
        for (const id of ["tonight-view", "tonight-other", "tonight-cta"]) {
          const b = await box(page, id);
          expect(b.x, `${id} ${where}`).toBeGreaterThanOrEqual(card.x);
          expect(b.x + b.width, `${id} ${where}`).toBeLessThanOrEqual(card.x + card.width + 0.5);
          expect(b.height, `${id} ${where}`).toBeGreaterThanOrEqual(44);
          expect(overlap(b, bottle), `${id} under the bottle, ${where}`).toBe(false);
        }
        // "Help me choose" is always there in full: only its hint may give way
        const cta = page.getByTestId("tonight-cta");
        const label = (await cta.getByText("Help me choose", { exact: true }).boundingBox())!;
        const ctaBox = await box(page, "tonight-cta");
        expect(label.x + label.width, where).toBeLessThanOrEqual(ctaBox.x + ctaBox.width - 12);
        // the bottle stands on the card, never beside the screen
        expect(bottle.x, where).toBeGreaterThanOrEqual(0);
        expect(bottle.x + bottle.width, where).toBeLessThanOrEqual(widths.screen);

        if (turn === 0)
          await page.screenshot({
            path: shot(`home-hard-${size.width}-${project()}`),
            fullPage: true,
          });
        await other(page).click();
      }
      // the figures are the way into Insights, and say so
      const figures = page.getByTestId("insights-entry");
      await expect(figures).toHaveAccessibleName(/6 bottles · 3 wines\s*Insights/);
      await figures.scrollIntoViewIfNeeded();
      await expect(figures.getByText("Insights", { exact: true })).toBeInViewport();
      expect((await figures.boundingBox())!.height, at).toBeGreaterThanOrEqual(44);
    }
    // accessible at the narrowest size, in both themes
    await page.setViewportSize(sizes[0]!);
    for (const scheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(900);
      await expect.poll(() => audit(page)).toEqual([]);
      await page.screenshot({
        path: shot(`home-hard-${scheme}-${sizes[0]!.width}-${project()}`),
        fullPage: true,
      });
    }
  });

  test("Something else changes the words and the bottle, and moves nothing else", async ({
    page,
    request,
  }) => {
    await webkitFriendly(page);
    const { email, householdId } = await arrive(page, "pickstay");
    const { call } = await apiClient(request, email);
    await furnishHard(page, call, householdId);
    if (project() === "phone") await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/");
    await expect(hero(page).getByRole("heading", { level: 2 })).toBeVisible();
    await page.waitForTimeout(900);

    // where things are on the page itself (a tap may scroll the button into view: that is not a move)
    const places = async () => {
      const scrolled = await page.evaluate(() => window.scrollY);
      const out: Record<string, Box> = {};
      for (const id of [
        "tonight-hero",
        "tonight-view",
        "tonight-other",
        "tonight-cta",
        "tonight-bottle",
      ])
        out[id] = await box(page, id);
      out.next = (await page.getByRole("heading", { name: "Time to open" }).boundingBox())!;
      for (const b of Object.values(out)) b.y = Math.round(b.y + scrolled);
      return out;
    };
    const before = await places();
    const seen = new Set<string>();
    for (let turn = 0; turn < 3; turn++) {
      seen.add((await hero(page).getByRole("heading", { level: 2 }).textContent())!);
      await other(page).click();
      await page.waitForTimeout(700);
      expect(await places(), `after ${turn + 1} times`).toEqual(before);
    }
    // a name of one line and one of three lines both came by
    expect([...seen].sort()).toEqual(["Blanc de Blancs Extra Brut", LONG.name, "Riesling"].sort());
    // one heading names tonight's bottle; the words kept in reserve are not read out
    await expect(hero(page).getByRole("heading")).toHaveCount(1);
  });

  test("a notch and a home indicator: Home keeps clear of them, upright and on its side", async ({
    page,
    request,
  }) => {
    test.skip(project() !== "phone", "a phone's cut-outs");
    const { email, householdId } = await arrive(page, "picknotch");
    const { call } = await apiClient(request, email);
    await furnish(call, householdId);
    // the browser is told where the screen is cut, as a phone tells Safari (the pages are laid out edge to edge)
    const cdp = await page.context().newCDPSession(page);
    const cases = [
      { size: { width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } },
      { size: { width: 844, height: 390 }, insets: { top: 0, bottom: 21, left: 47, right: 47 } },
    ];
    for (const { size, insets } of cases) {
      await page.setViewportSize(size);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets });
      await page.goto("/");
      const at = `${size.width}x${size.height}`;
      await expect(hero(page).getByRole("heading", { name: "Prime Claret" })).toBeVisible();
      // the cut-outs are really there for the page
      expect(
        await page.evaluate(() => {
          const probe = document.createElement("div");
          probe.style.cssText =
            "position:fixed;height:env(safe-area-inset-top);width:env(safe-area-inset-left)";
          document.body.append(probe);
          const r = probe.getBoundingClientRect();
          probe.remove();
          return [r.height, r.width];
        }),
        at,
      ).toEqual([insets.top, insets.left]);

      // the first line of the page starts under the status bar
      expect((await box(page, "home-today")).y, at).toBeGreaterThanOrEqual(insets.top);
      // the card, its bottle and everything that can be tapped in it stay between the cut-outs at the sides
      for (const id of [
        "tonight-hero",
        "tonight-bottle",
        "tonight-view",
        "tonight-other",
        "tonight-cta",
      ]) {
        const b = await box(page, id);
        expect(b.x, `${id} ${at}`).toBeGreaterThanOrEqual(insets.left);
        expect(b.x + b.width, `${id} ${at}`).toBeLessThanOrEqual(size.width - insets.right);
      }
      // (the figures' own words: the line's hover ground reaches a hair further out)
      expect((await box(page, "home-summary")).x, at).toBeGreaterThanOrEqual(insets.left);
      // the way into food pairing can be brought clear of the tab bar, which stands above the home indicator
      await page.getByTestId("tonight-cta").scrollIntoViewIfNeeded();
      const bar = (await page.locator("nav.bottom-0").filter({ visible: true }).boundingBox())!;
      expect(bar.y + bar.height, at).toBeLessThanOrEqual(size.height);
      const cta = await box(page, "tonight-cta");
      if (cta.y + cta.height > bar.y) {
        await page.mouse.wheel(0, cta.y + cta.height - bar.y + 8);
        await page.waitForTimeout(200);
      }
      expect((await box(page, "tonight-cta")).y + cta.height, at).toBeLessThanOrEqual(bar.y);
      // and the end of the page is not left under the bar
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(200);
      const end = await page.locator("main").evaluate((main) => {
        return (
          main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom)
        );
      });
      expect(end, at).toBeLessThanOrEqual(bar.y);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        at,
      ).toBe(true);
      await page.screenshot({ path: shot(`home-notch-${at}-${project()}`) });
    }
  });
});
