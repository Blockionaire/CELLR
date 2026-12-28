import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { test, type BrowserContext, type Page } from "@playwright/test";
import {
  APP_URL,
  confirmAge,
  INTERACTIVE_URL,
  MILESTONE1_URL,
  signIn,
  sql,
  uniqueEmail,
} from "./helpers";
import { CELLAR_VIEW_COOKIE } from "../src/features/cellar/view-mode";
import { seedPrototypeCellar, seedRedesignCellar, type Seeded } from "./redesign-fixtures";

/**
 * Not a test: the photographer of Redesign 2.0 (docs/sprints/redesign-2/BASELINE.md). It fills one believable
 * household with synthetic wines (fictional bottles of real-sounding names, long Dutch and Italian names among
 * them), then photographs every user-facing page in English and Dutch, in Maison and Noir, on a phone and on a
 * desktop. A second, empty account gives the empty states. Nothing here is production data.
 *
 *   REDESIGN_BASELINE=1 SHOTS_DIR=/some/dir pnpm exec playwright test redesign-baseline --project=desktop
 *
 * SCREENS=home,cellar · LOCALES=nl · THEMES=dark · SIZES=phone narrow it down. The same spec photographs the "after"
 * of every later phase: only SHOTS_DIR changes.
 *
 * REDESIGN_DATASET=prototype fills the household with the made-up cellar of the screen prototypes instead, so a
 * production page and a prototype can be compared on the same wines (phase 1d).
 *
 * REDESIGN_AXE=1 also runs the automated accessibility rules (WCAG 2.1 A and AA) on every page as it is
 * photographed, in that language, theme and size, and writes what it finds to SHOTS_DIR/axe.json. It reports and
 * never fails: the photographer is not a test (phase 2a).
 */
test.skip(!process.env.REDESIGN_BASELINE, "only when asked for (REDESIGN_BASELINE=1)");

const OUT = process.env.SHOTS_DIR ?? "test-results/redesign-baseline";
const only = (list: string | undefined) => (list ? list.split(",") : null);
const PICK = {
  screens: only(process.env.SCREENS),
  locales: only(process.env.LOCALES),
  themes: only(process.env.THEMES),
  sizes: only(process.env.SIZES),
};

const SIZES = [
  { name: "phone", width: 390, height: 844, mobile: true, scale: 2, core: false },
  { name: "desktop", width: 1280, height: 800, mobile: false, scale: 1, core: false },
  // the extra sizes photograph the six core screens only
  { name: "phone-small", width: 360, height: 640, mobile: true, scale: 2, core: true },
  { name: "phone-large", width: 430, height: 932, mobile: true, scale: 2, core: true },
  { name: "tablet", width: 820, height: 1180, mobile: true, scale: 1, core: true },
] as const;

type Shot = {
  name: string;
  /** Where to go; a function when it needs an id from the seed. */
  url: string;
  /** One of the six screens the redesign is judged on: also taken on the extra sizes. */
  core?: boolean;
  /** Another server of the same build (the feature switches production runs). */
  base?: string;
  /** Something to do before the picture (open a sheet, wait for an answer). */
  act?: (page: Page) => Promise<void>;
};

const screensFor = (s: Seeded): Shot[] => [
  { name: "home", url: "/", core: true },
  { name: "cellar-grid", url: "/cellar", core: true },
  {
    name: "cellar-filter-sheet",
    url: "/cellar",
    act: async (p) => {
      await p
        .getByRole("button", { name: /^(Filter|Filters|Filteren)/ })
        .first()
        .click();
      await p.getByRole("dialog").waitFor();
    },
  },
  {
    // the racks view is a choice the cellar remembers in a cookie, not an address
    name: "cellar-racks",
    url: "/cellar",
    act: async (p) => {
      await p.context().addCookies([{ name: CELLAR_VIEW_COOKIE, value: "racks", url: APP_URL }]);
      await p.reload();
      await p.waitForLoadState("networkidle");
      await p.context().clearCookies({ name: CELLAR_VIEW_COOKIE });
    },
  },
  { name: "wine-detail-photo", url: `/cellar/${s.photo}`, core: true, base: MILESTONE1_URL },
  { name: "wine-detail-plain", url: `/cellar/${s.plain}`, base: MILESTONE1_URL },
  { name: "cellar-add", url: "/cellar/add", base: MILESTONE1_URL },
  { name: "cellar-history", url: "/cellar/history" },
  { name: "wishlist", url: "/wishlist" },
  { name: "wishlist-add", url: "/wishlist/add" },
  { name: "scan", url: "/scan", core: true, base: MILESTONE1_URL },
  { name: "sommelier", url: "/sommelier", core: true, base: INTERACTIVE_URL },
  { name: "purchase-check", url: "/sommelier/purchase-check", base: MILESTONE1_URL },
  { name: "tonight", url: "/tonight" },
  {
    name: "tonight-answer",
    url: `/tonight?ask=${encodeURIComponent("Biefstuk van de grill vanavond")}`,
    act: async (p) => {
      await p.locator('[role="log"] article').first().waitFor({ timeout: 30_000 });
    },
  },
  { name: "insights", url: "/insights", core: true },
  { name: "ratings", url: "/ratings" },
  { name: "taste-profile", url: "/taste-profile" },
  { name: "friends", url: "/friends" },
  { name: "profile", url: "/profile" },
  { name: "profile-import", url: "/profile/import" },
  { name: "about-ratings", url: "/about/ratings", base: MILESTONE1_URL },
  { name: "not-found", url: "/this-page-does-not-exist" },
];

const EMPTY: Shot[] = [
  { name: "empty-home", url: "/" },
  { name: "empty-cellar", url: "/cellar" },
  { name: "empty-insights", url: "/insights" },
  { name: "empty-sommelier", url: "/sommelier" },
  { name: "empty-wishlist", url: "/wishlist" },
  { name: "empty-ratings", url: "/ratings" },
];

async function setLocale(email: string, locale: string) {
  await sql(
    "update public.profiles set locale = $2 where id = (select id from auth.users where email = $1)",
    [email, locale],
  );
}

async function photograph(
  context: BrowserContext,
  shots: Shot[],
  suffix: string,
  coreOnly: boolean,
) {
  const page = await context.newPage();
  for (const shot of shots) {
    if (coreOnly && !shot.core) continue;
    if (PICK.screens && !PICK.screens.includes(shot.name)) continue;
    await page.goto((shot.base ?? APP_URL) + shot.url);
    await page.waitForLoadState("networkidle");
    if (shot.act) await shot.act(page);
    // arrival animations (the staggered `.reveal`, a sheet) have run out
    await page.waitForTimeout(900);
    // what a person sees on arrival, before scrolling: the picture the redesign is judged on first
    if (shot.core)
      await page.screenshot({
        path: path.join(OUT, `${shot.name}--${suffix}--fold.jpg`),
        type: "jpeg",
        quality: 80,
      });
    // pictures further down load when they come near the screen: pass by all of them once, then back to the top
    if (!shot.act) {
      await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += window.innerHeight) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 120));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(300);
    }
    await page.screenshot({
      path: path.join(OUT, `${shot.name}--${suffix}.jpg`),
      type: "jpeg",
      quality: 72,
      fullPage: true,
    });
    if (AXE) {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      AXE.push({
        page: shot.name,
        view: suffix,
        violations: violations.map((v) => ({
          rule: v.id,
          help: v.help,
          nodes: v.nodes.map((n) => ({
            target: n.target.join(" "),
            html: n.html.slice(0, 200),
            why: (n.any[0]?.message ?? n.failureSummary ?? "").slice(0, 300),
          })),
        })),
      });
    }
  }
  await page.close();
}

type Finding = {
  page: string;
  view: string;
  violations: {
    rule: string;
    help: string;
    nodes: { target: string; html: string; why: string }[];
  }[];
};
const AXE: Finding[] | null = process.env.REDESIGN_AXE ? [] : null;

test("photograph every page: en and nl, Maison and Noir, phone and desktop", async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(3_600_000);
  fs.mkdirSync(OUT, { recursive: true });
  const seeded =
    process.env.REDESIGN_DATASET === "prototype"
      ? await seedPrototypeCellar(page, request)
      : await seedRedesignCellar(page, request);
  const state = await page.context().storageState();

  // a second person with nothing yet: the empty states (and, before that, the first-run screens)
  const fresh = await browser.newContext();
  const freshPage = await fresh.newPage();
  const freshEmail = uniqueEmail("redesign-empty");
  await signIn(freshPage, freshEmail);
  await confirmAge(freshPage);
  await freshPage.screenshot({
    path: path.join(OUT, "onboarding--desktop-en-light.jpg"),
    type: "jpeg",
    quality: 72,
  });
  await freshPage.getByLabel("Household name").fill("Huis aan de gracht");
  await freshPage.getByRole("button", { name: "Create household" }).click();
  await freshPage.getByLabel("Your name").fill("Sanne");
  await freshPage.getByRole("button", { name: "Let's go" }).click();
  await freshPage.waitForURL((url) => url.pathname === "/");
  await freshPage.waitForLoadState("networkidle");
  const emptyState = await fresh.storageState();
  await fresh.close();

  for (const locale of ["en", "nl"].filter((l) => !PICK.locales || PICK.locales.includes(l))) {
    await setLocale(seeded.email, locale);
    await setLocale(freshEmail, locale);
    for (const size of SIZES.filter((s) => !PICK.sizes || PICK.sizes.includes(s.name))) {
      for (const scheme of (["light", "dark"] as const).filter(
        (t) => !PICK.themes || PICK.themes.includes(t),
      )) {
        const suffix = `${size.name}-${locale}-${scheme}`;
        const options = {
          viewport: { width: size.width, height: size.height },
          deviceScaleFactor: size.scale,
          isMobile: size.mobile,
          hasTouch: size.mobile,
          colorScheme: scheme,
          locale: locale === "nl" ? "nl-NL" : "en-US",
        };
        const cookies = [APP_URL, MILESTONE1_URL, INTERACTIVE_URL].map((url) => ({
          name: "locale",
          value: locale,
          url,
        }));
        const context = await browser.newContext({ ...options, storageState: state });
        await context.addCookies(cookies);
        await photograph(context, screensFor(seeded), suffix, size.core);
        await context.close();

        if (!size.core) {
          const empty = await browser.newContext({ ...options, storageState: emptyState });
          await empty.addCookies(cookies);
          await photograph(empty, EMPTY, suffix, false);
          await empty.close();

          const out = await browser.newContext(options);
          await out.addCookies(cookies);
          await photograph(out, [{ name: "sign-in", url: "/sign-in" }], suffix, false);
          await out.close();
        }
      }
    }
  }
  if (AXE) fs.writeFileSync(path.join(OUT, "axe.json"), JSON.stringify(AXE, null, 2));
});
