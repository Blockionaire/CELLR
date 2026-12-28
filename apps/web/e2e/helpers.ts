import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";

import { STACK } from "./stack";

export { STACK };

/**
 * Where the app under test is served: the default server, or the one `E2E_BASE_URL` names (playwright.config.ts
 * uses the same rule for `baseURL`). Requests that must look same-origin, and cookies set before the first
 * navigation, take their address from here instead of a fixed port.
 */
export const APP_URL = process.env.E2E_BASE_URL || "http://localhost:3100";
export const PUBLISHABLE_KEY = "sb_publishable_localstack_0000000000";

/** A fresh, never-before-seen address on the allowed test domain. */
export const uniqueEmail = (label = "user") =>
  `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}@example.test`;

/** Reads the one-time code the way a person would read it from their inbox. */
export async function codeFor(email: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const { code } = (await (
      await fetch(`${STACK}/__test/otp?email=${encodeURIComponent(email)}`)
    ).json()) as { code: string | null };
    if (code) return code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`No sign-in code was issued for ${email}`);
}

/** Runs SQL against the local database (test fixture only). */
export async function sql<T = Record<string, unknown>>(
  query: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await fetch(`${STACK}/__test/sql`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sql: query, params }),
  });
  if (!res.ok) throw new Error(`SQL failed: ${await res.text()}`);
  return ((await res.json()) as { rows: T[] }).rows;
}

/** Signs in through the real UI: email → code from the "inbox" → typed into the app. */
/**
 * A translation the browser was not handed fails the test it happens in. A page takes only the translations its
 * own client components use (src/i18n/client-messages.ts); one that is missing shows its key instead of a sentence
 * and next-intl reports MISSING_MESSAGE on the console. Every test that signs in watches for that, so the whole
 * suite, with its sheets, dialogs and error messages, is the net. Thrown from the listener: Playwright fails the
 * running test on an error nobody caught.
 */
const watchedForTranslations = new WeakSet<Page>();
export function failOnMissingTranslation(page: Page) {
  if (watchedForTranslations.has(page)) return;
  watchedForTranslations.add(page);
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("MISSING_MESSAGE"))
      throw new Error(`a translation is missing on ${page.url()}: ${message.text()}`);
  });
}

export async function signIn(page: Page, email: string) {
  failOnMissingTranslation(page);
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send me a code" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByLabel("Sign-in code").fill(await codeFor(email));
  // Without a PIN the app offers one first: not now.
  await page.waitForFunction(
    () =>
      !location.pathname.startsWith("/sign-in") ||
      document.querySelector('[data-testid="pin-offer"]') !== null,
  );
  if (new URL(page.url()).pathname.startsWith("/sign-in"))
    await page.getByTestId("pin-offer").getByRole("button", { name: "Not now" }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/sign-in"));
}

/** First-run, for a new person: the question before anything else. Ends on the household step (or the name's). */
export async function confirmAge(page: Page) {
  await expect(page.getByRole("heading", { name: "First, one question" })).toBeVisible();
  await page.getByRole("checkbox", { name: "I am 18 or older" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
}

/** First-run: say you are 18 or older, create a household, then give your name. Ends on Home. */
export async function onboardCreate(page: Page, household: string, name: string) {
  await confirmAge(page);
  await expect(page.getByRole("heading", { name: "Who shares this cellar?" })).toBeVisible();
  await page.getByLabel("Household name").fill(household);
  await page.getByRole("button", { name: "Create household" }).click();
  await expect(page.getByRole("heading", { name: "What should we call you?" })).toBeVisible();
  await page.getByLabel("Your name").fill(name);
  // The last step ends with router.replace("/") and router.refresh() (onboarding-flow.tsx): the URL is "/" before
  // the server has rendered the layout for them. A layout rendered after the test changed the profile (a test that
  // makes the person Dutch next, with SQL) carries the new language, and LocaleSync then reloads the page by itself,
  // in the middle of whatever the test does next: its page.goto fails with net::ERR_ABORTED. So the person has
  // arrived once those renders are in, not when the address changes. (Prefetches render nothing on the page.)
  // Both renders of "/" are asked for before the address changes; the wait counts them, so it cannot pass before
  // it has seen one. Ended means answered or cancelled: a cancelled render is not coming either.
  const rendering = new Set<Request>();
  let home = 0;
  const isRender = (r: Request) =>
    r.headers()["rsc"] !== undefined &&
    !Object.keys(r.headers()).some((h) => h.startsWith("next-router-") && h.includes("prefetch"));
  const start = (r: Request) => {
    if (!isRender(r)) return;
    rendering.add(r);
    if (new URL(r.url()).pathname === "/") home += 1;
  };
  const end = (r: Request) => void rendering.delete(r);
  const gone = () => rendering.clear(); // a new document: what the old one was loading is not coming
  page.on("request", start);
  page.on("requestfinished", end);
  page.on("requestfailed", end);
  page.on("domcontentloaded", gone);
  try {
    await page.getByRole("button", { name: "Let's go" }).click();
    await page.waitForURL((url) => url.pathname === "/");
    // The same budget as the address change had (none of its own: the test's), so a slow first render is waited for.
    await expect
      .poll(() => ({ home: home > 0, inFlight: rendering.size }), {
        message: "the layout's renders of Home are in",
        timeout: 30_000,
      })
      .toEqual({ home: true, inFlight: 0 });
  } finally {
    page.off("request", start);
    page.off("requestfinished", end);
    page.off("requestfailed", end);
    page.off("domcontentloaded", gone);
  }
}

/** Signs in over HTTP only (what a native app does) and returns its access token. */
export async function sessionToken(email: string): Promise<string> {
  await fetch(`${STACK}/auth/v1/otp`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, create_user: true }),
  });
  const res = await fetch(`${STACK}/auth/v1/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, token: await codeFor(email), type: "email" }),
  });
  const body = (await res.json()) as { access_token?: string };
  if (!body.access_token) throw new Error(`Could not sign ${email} in: ${JSON.stringify(body)}`);
  return body.access_token;
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

export async function api(
  request: APIRequestContext,
  token: string,
  method: "get" | "post" | "patch" | "delete" | "put",
  path: string,
  data?: unknown,
) {
  return request[method](`/api/v1${path}`, {
    headers: bearer(token),
    ...(data === undefined ? {} : { data }),
  });
}

export const stamp = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

/**
 * Waits until an element and everything in it stand still: every CSS animation and transition running on it has
 * finished (one that repeats forever is not waited for). An audit measures colours as they are at that moment, and a
 * sheet that is still fading in (globals.css `sheet-in`: 260 ms from opacity 0) is not yet the colour it will be:
 * axe then reports its text as low-contrast. Nothing is skipped or sped up; this only waits.
 */
export async function settled(locator: Locator) {
  await locator.evaluate((el) =>
    Promise.all(
      el
        .getAnimations({ subtree: true })
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}

/**
 * Waits until an element that `motion` brings in (`initial={{ opacity: 0, y: … }}`) has arrived: fully there and no
 * longer moved. `settled` cannot wait for this. The library steps the move itself, frame by frame, starting with the
 * first frame the browser draws after the element is there, so the browser knows of no animation to wait for, and on
 * a page that is slow to draw the move starts late: the element then stands at its starting offset long after every
 * CSS animation around it has ended. At rest the library writes `opacity: 1` and `transform: none`; until then the
 * element is lower (or elsewhere) than where it will be, and a measurement of its place is one of a moving thing.
 */
export async function arrived(locator: Locator) {
  await expect(locator).toHaveCSS("opacity", "1");
  await expect(locator).toHaveCSS("transform", "none");
}

/**
 * Presses a choice that shows its state (a chip: `aria-pressed`) and waits until it shows the new one.
 *
 * The cellar's filters and sort change inside a React transition that moves the cards with a view transition
 * (features/cellar/cellar-screen.tsx). React takes no events between the moment it has decided what to draw and the
 * moment the browser lets it draw (its commit switches them off, and with a view transition the browser first takes a
 * picture of the old page). A press that falls in that gap, a frame or more on a slow machine, is dropped without a
 * trace: the next chip is not chosen, or "Show 5 wines" does not close the sheet. Once the chip shows the choice,
 * the page is drawn and listening again. Nobody presses two things within a frame; a test does, so it waits for
 * what a person would see.
 */
export async function choose(chip: Locator, pressed = true) {
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", String(pressed));
}

/**
 * Listens for a sheet (a native `<dialog>`, ui/sheet.tsx) closing; call it while the sheet is open, and await what
 * it returns once the sheet has been told to close. A closed dialog is hidden at once, but tells the page so a
 * moment later (its `close` event is queued), and a sheet opened again before that takes the late event for a new
 * request to close and shuts again. Nobody presses that fast; a test does, so it waits for the event the page
 * itself waits for. The listener is added after the page's own, so the page has heard it first.
 */
export async function heardClosing(dialog: Locator) {
  const heard = await dialog.evaluateHandle((el) => ({
    closed: new Promise<void>((done) => el.addEventListener("close", () => done(), { once: true })),
  }));
  return async () => {
    await heard.evaluate((h) => h.closed);
    await heard.dispose();
  };
}

/**
 * Waits until no message (toast) is on the screen any more. A message fades in and, a few seconds later, out
 * (ui/toast.tsx), and while it fades its words are part of the page at a fraction of their colour: an audit that
 * falls in that moment reports them as low-contrast, though at rest they are not. A plain message leaves by itself
 * after 3.5 s, so this only waits (the usual five seconds at most); it presses and hides nothing.
 */
export async function messagesGone(page: Page) {
  await expect(page.locator('[role="status"][popover] > *')).toHaveCount(0);
}

/** WCAG 2.1 AA violations on the current page, as readable one-liners (empty = clean). */
export async function audit(page: Page) {
  // While a page refreshes, Next.js replaces the <title>; for a moment there is none. Wait for it:
  // a page that never gets a title still fails here.
  await expect(page).toHaveTitle(/\S/);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.length}) — ${v.nodes[0]?.target.join(" ")}`,
  );
}

/** A signed-in person with a household, ready to use the cellar. */
export async function arrive(page: Page, label: string) {
  const email = uniqueEmail(label);
  const household = `House ${stamp()}`;
  await signIn(page, email);
  await onboardCreate(page, household, "Joost");
  const [row] = await sql<{ id: string }>("select id from public.households where name = $1", [
    household,
  ]);
  return { email, household, householdId: row!.id };
}

export const wineBody = {
  producer: "Domaine Test",
  name: "Chablis Premier Cru",
  type: "white",
  countryCode: "FR",
  region: "Burgundy",
};

/** What a native app would do: sign in over HTTP and call the API with a bearer token. */
export async function apiClient(request: APIRequestContext, email: string) {
  const token = await sessionToken(email);
  const call = async <T = Record<string, unknown>>(
    method: "get" | "post" | "patch" | "put" | "delete",
    path: string,
    data?: unknown,
    expected?: number,
  ) => {
    const res = await api(request, token, method, path, data);
    if (expected !== undefined) expect(res.status(), `${method} ${path}`).toBe(expected);
    return { status: res.status(), body: (await res.json().catch(() => null)) as T };
  };
  return { token, call };
}

/**
 * A real, decodable JPEG, drawn in the browser (the test machine has no image tools): a wine-coloured
 * "label" with the given words on it. `exif` hides a position and a camera serial in the file, the way a
 * phone does, so tests can prove they do not survive an upload.
 */
export async function makeJpeg(
  page: Page,
  options: { width?: number; height?: number; words?: string; exif?: boolean; color?: string } = {},
): Promise<Buffer> {
  const {
    width = 600,
    height = 800,
    words = "Test Label",
    exif = false,
    color = "#7d2234",
  } = options;
  const base64 = await page.evaluate(
    ([w, h, text, fill]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#f4ecd8";
      ctx.fillRect(w * 0.1, h * 0.12, w * 0.8, h * 0.76);
      ctx.fillStyle = "#2a1e19";
      ctx.font = `${Math.round(w / 10)}px serif`;
      ctx.textAlign = "center";
      ctx.fillText(text, w / 2, h / 2);
      return canvas.toDataURL("image/jpeg", 0.9).split(",")[1]!;
    },
    [width, height, words, color] as const,
  );
  const jpeg = Buffer.from(base64, "base64");
  if (!exif) return jpeg;
  const body = Buffer.from("Exif\0\0GPS 52.3676N 4.9041E SerialNumber 0042", "latin1");
  const segment = Buffer.concat([
    Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 0xff]),
    body,
  ]);
  return Buffer.concat([jpeg.subarray(0, 2), segment, jpeg.subarray(2)]);
}

/** The AI's profile of a wine (as the app saves it), with a window the AI was fairly sure of. */
export async function aiWindow(householdId: string, wineName: string, from: number, until: number) {
  const [v] = await sql<{ id: string }>(
    `select v.id from public.wine_vintages v join public.wines w on w.id = v.wine_id
      where w.name = $1 and w.owner_household_id = $2`,
    [wineName, householdId],
  );
  const output = {
    summary: "A test wine.",
    style: "",
    grapes: [],
    tasting: "",
    serving: null,
    decantMinutes: null,
    abvPercent: null,
    drinkWindow: { from, until },
    pairings: [],
    aging: "",
    value: null,
    confidence: "medium",
  };
  await sql(
    `insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at)
     values ($1, $2, $3::jsonb, 'test', now())`,
    [householdId, v!.id, JSON.stringify(output)],
  );
}

/** Sets the star slider (tenths of a star) with the keyboard: Home is 1.0, each → adds a tenth. */
export async function rateStars(page: Page, stars: number) {
  const slider = page.getByTestId("stars-input").first();
  await slider.focus();
  await slider.press("Home");
  for (let i = 0; i < Math.round((stars - 1) * 10); i++) await slider.press("ArrowRight");
}

/**
 * Asks one of the Sommelier's example questions. On a phone only the first two show; the others wait behind
 * "More ideas", so the sheet is opened first (retried until the page is live and it opens).
 */
export async function askExample(page: Page, name: string) {
  const inline = page.getByRole("button", { name, exact: true });
  // the examples are on screen first (the page may still be showing its loading state)
  await expect(page.getByTestId("example-questions")).toBeVisible();
  if (!(await inline.isVisible())) {
    await expect(async () => {
      await page.getByTestId("more-ideas").click();
      await expect(page.getByTestId("more-ideas-list")).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });
  }
  await page.getByRole("button", { name, exact: true }).click();
}

/** The same build with every Wine Intelligence feature switched on (playwright.config.ts). */
export const FEATURES_URL = "http://localhost:3101";

/**
 * The same build declaring itself a Vercel preview deployment (playwright.config.ts): the only kind of production
 * build on which the Smart Cellar template gallery is open.
 */
export const PREVIEW_URL = "http://localhost:3102";

/**
 * The same build with exactly milestone 1's switches (playwright.config.ts): ratings, the sources panel and the wine
 * search on; community reviews and the scan resolver off, as in production until milestone 2.
 */
export const MILESTONE1_URL = "http://localhost:3103";

/**
 * The same build with only the Sommelier's interactive answers switched on (`sommelier_interactive`), over the V1+
 * parts production runs (playwright.config.ts).
 */
export const INTERACTIVE_URL = "http://localhost:3104";

/**
 * The same build with exactly production's feature switches, from the approved profile (playwright.config.ts,
 * e2e/profiles/production-profile.ts). Started only when a profile is configured.
 */
export const PRODUCTION_PROFILE_URL = "http://localhost:3105";

/**
 * A wine offered on the "choose a wine" screen. The classic list offers each wine as a button; the wine search
 * (feature `wine_search`) offers it as an option of a listbox. A test that means "choose this wine" uses this, so
 * it holds whichever of the two the server shows. Tests of the search itself (wine-search.spec.ts) stay exact.
 */
export const wineChoice = (scope: Page | Locator, name: string | RegExp) =>
  scope.getByRole("button", { name }).or(scope.getByRole("option", { name }));

/** The field of that screen: a searchbox in the classic list, a combobox in the wine search; one label for both. */
export const wineField = (scope: Page | Locator) =>
  scope.getByLabel("Search your wines, or add a new one");

/**
 * Hands files to a file field once the screen can notice them. Right after a navigation the field is already on
 * the page while React has not taken it over yet; a file set in that gap is never seen, and the test then waits
 * for a result that will not come (the scan specs failed this way now and then, on `main` too). React marks every
 * element it has taken over, so wait for that mark first. A person cannot hit this: they need the button to work.
 */
export async function chooseFile(input: Locator, files: Parameters<Locator["setInputFiles"]>[0]) {
  await expect
    .poll(
      () => input.evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps$"))),
      { timeout: 15_000 },
    )
    .toBe(true);
  await input.setInputFiles(files);
}
