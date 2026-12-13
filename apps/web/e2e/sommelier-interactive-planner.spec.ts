import fs from "node:fs";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { apiClient, arrive, audit, INTERACTIVE_URL, sql } from "./helpers";
import {
  ask,
  DUTCH,
  expectNoSidewaysScroll,
  furnish,
  marker,
  modelCalls,
  program,
  refOf,
  setLocale,
} from "./sommelier-v1plus";

/**
 * SOMMELIER INTERACTIVE UX 1.0, THE QUANTITY PLANNER AND THE DRINKING-WINDOW TIMELINE (PR C). On the server with
 * the switch `sommelier_interactive` on (playwright.config.ts, the fifth server):
 *
 *  - the reported scenario (a wine discussed, then "how many bottles of it do I need for 6 people?") shows the
 *    planner with the answer's own numbers; people and glasses each can be changed by slider, buttons, typing and
 *    keyboard, and "reset" goes back; all of it without one request to the app's API and without a model call;
 *    after a reload the kept answer shows its original numbers;
 *  - the timeline's year is chosen by keyboard, by tapping the bar and by its buttons, again without a request.
 *
 * States the cellar cannot be brought into from outside (a reserved bottle whose size is not recorded, a window
 * with one year) are shown from a kept answer changed in the database: that is how such an answer would arrive.
 */

test.use({ baseURL: INTERACTIVE_URL });

const SHOTS = "test-results/shots/c";
const shot = (name: string) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  return `${SHOTS}/${name}-${test.info().project.name}.png`;
};
const THIS_YEAR = new Date().getUTCFullYear();

/**
 * Every request the page makes from now on; `api` are the ones to the app's own API. Next's own prefetch of a link
 * that scrolls into view (the wine page behind "view wine") is not something an interaction asked for: it is
 * counted apart.
 */
function watchRequests(page: Page) {
  const all: string[] = [];
  const prefetches: string[] = [];
  const listen = (r: Request) =>
    (r.headers()["next-router-prefetch"] ? prefetches : all).push(
      `${r.method()} ${new URL(r.url()).pathname}`,
    );
  page.on("request", listen);
  return {
    all,
    prefetches,
    api: () => [...all, ...prefetches].filter((r) => / \/api\//.test(r)),
    stop: () => page.off("request", listen),
  };
}

/** A picture of one part, clear of the question field that floats over the foot of the screen. */
async function picture(part: Locator, name: string) {
  await part.evaluate((el) => {
    el.scrollIntoView({ block: "start" });
    window.scrollBy(0, -96);
  });
  await part.screenshot({ path: shot(name) });
}

/** Opens a wine's card (collapsed at first, PR B) when it is not open yet. */
async function openCard(card: Locator) {
  const button = card.getByRole("heading", { level: 3 }).getByRole("button");
  if ((await button.getAttribute("aria-expanded")) !== "true") await button.click();
  await expect(button).toHaveAttribute("aria-expanded", "true");
}

/** The planner of the newest answer (after a reload the only one open). */
const openPlanner = (log: Locator) =>
  log.locator('[data-testid="interactive-planner"]:visible').last();

/**
 * One number of the planner: its slider, its number field (named with the range it takes: "Personen (1–500)") and
 * its two buttons. `label` is the start of the name they share (the glasses add "· vuistregel" until touched).
 */
function control(planner: Locator, label: string, fewer: string, more: string) {
  const start = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return {
    slider: planner.getByRole("slider", { name: new RegExp(`^${start}( · [^(]+)?$`) }),
    field: planner.getByRole("textbox", { name: new RegExp(`^${start}.* \\(`) }),
    fewer: planner.getByRole("button", { name: new RegExp(`^${start}.*: ${fewer}$`) }),
    more: planner.getByRole("button", { name: new RegExp(`^${start}.*: ${more}$`) }),
  };
}

async function type(field: Locator, text: string) {
  await field.fill(text);
  await field.press("Enter");
}

/** Taps a native slider at a share of its width. */
async function tapAt(page: Page, slider: Locator, share: number) {
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  await page.mouse.click(box.x + 1 + (box.width - 2) * share, box.y + box.height / 2);
}

/** Drags a native slider from one share of its width to another. */
async function drag(page: Page, slider: Locator, from: number, to: number) {
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const y = box.y + box.height / 2;
  const x = (share: number) => box.x + 1 + (box.width - 2) * share;
  await page.mouse.move(x(from), y);
  await page.mouse.down();
  await page.mouse.move(x((from + to) / 2), y, { steps: 4 });
  await page.mouse.move(x(to), y, { steps: 4 });
  await page.mouse.up();
}

/** The newest answer of the person's kept conversation, changed in place (as an older or odd answer would be). */
async function changeKeptAnswer(
  email: string,
  which: "first" | "last",
  path: string,
  value: unknown,
) {
  await sql(
    `update public.sommelier_messages set answer = jsonb_set(answer, $2::text[], $3::jsonb, true)
     where id = (
       select m.id from public.sommelier_messages m
       where m.user_id = (select id from auth.users where email = $1) and m.role = 'assistant'
         and m.answer ? 'interactive'
       order by m.seq ${which === "first" ? "asc" : "desc"} limit 1)`,
    [email, `{${path}}`, JSON.stringify(value)],
  );
}

/** An AI profile as the wine page stores it, with a drinking window (the local stack's fake model answers it). */
const PROFILE = {
  summary: "A ripe, structured Bordeaux with plenty of life ahead.",
  style: "Full-bodied red",
  grapes: ["Merlot"],
  tasting: "Plum and cedar.",
  serving_temp_min_c: 16,
  serving_temp_max_c: 18,
  decant_minutes: 30,
  abv_percent: 13.5,
  pairings: ["Lamb"],
  aging: "Should keep improving for another ten years.",
  body: 4,
  tannin: 4,
  sweetness: 1,
  acidity: 3,
  flavors: [{ group: "black_fruit", notes: ["Plum"] }],
  pairing_kinds: ["lamb"],
  drink_from_year: THIS_YEAR - 4,
  drink_until_year: THIS_YEAR + 14,
  country_code: "FR",
  region: "Bordeaux",
  appellation: "Pauillac",
  confidence: "medium",
  evidence: "producer",
  sources: [],
};

type Call = Awaited<ReturnType<typeof apiClient>>["call"];

/** One more wine in the test's own cellar (the shared furnishing stays as every other spec sees it). */
async function addWine(
  call: Call,
  wine: { producer: string; name: string; year: number },
  bottles: Array<{ quantity: number; formatMl?: number }>,
) {
  const w = (
    await call<{ id: string }>(
      "post",
      "/wines",
      { ...wine, year: undefined, type: "red", countryCode: "FR", region: "Bordeaux" },
      201,
    )
  ).body;
  const ids: string[] = [];
  for (const b of bottles)
    ids.push(
      ...(
        await call<{ bottleIds: string[] }>(
          "post",
          "/bottles",
          { wineId: w.id, year: wine.year, locationId: null, ...b },
          201,
        )
      ).body.bottleIds,
    );
  const [vintage] = await sql<{ id: string }>(
    "select id from public.wine_vintages where wine_id = $1",
    [w.id],
  );
  return { vintageId: vintage!.id, bottleIds: ids };
}

for (const narrow of [false, true])
  test(`the reported scenario${narrow ? " at 360×740" : ""}: the planner has the answer's numbers; slider, buttons, typing and keyboard change it without a request; reset; kept over a reload`, async ({
    page,
    request,
    isMobile,
  }) => {
    test.skip(narrow && !isMobile, "the narrow phone is a phone");
    test.setTimeout(120_000);
    if (narrow) await page.setViewportSize({ width: 360, height: 740 });
    const size = narrow ? "360" : isMobile ? "phone" : "desktop";
    const { email } = await arrive(page, "uxplan");
    const { call } = await apiClient(request, email);
    const ids = await furnish(call);
    // A wine only this cellar has: every question put to the model about this cellar carries its name.
    const tag = marker();
    await addWine(call, { producer: "Domaine Teller", name: `Cuvée ${tag}`, year: 2019 }, [
      { quantity: 1 },
    ]);
    await setLocale(email, "nl");

    const m1 = marker();
    await program(m1, {
      content: {
        answer: "De Tignanello 2018 is een krachtige Toscaan.",
        bottle_refs: [refOf(ids["Tignanello"]!)],
        verdict: "not_pairing",
        buy: [],
        used_taste: false,
      },
    });
    await page.goto("/sommelier");
    const log = page.getByRole("log", { name: "Gesprek" });
    await ask(page, `Vertel me eens over de Tignanello ${m1}`, DUTCH);
    await expect(log.getByText("krachtige Toscaan")).toBeVisible();
    // The counter works: that one question reached the model, with this cellar in it.
    expect(await modelCalls(tag)).toHaveLength(1);

    const m2 = marker();
    await ask(page, `Hoeveel flessen heb ik hiervan nodig voor 6 personen? ${m2}`, DUTCH);
    await expect(
      log.getByText(
        "Antinori Tignanello 2018: 6 flessen in je kelder, 0 gereserveerd, 6 vrij om te openen.",
        { exact: false },
      ),
    ).toBeVisible();
    await expect(
      log.getByText("Ruim genoeg: 6 vrij om te openen, 3 nodig (3 over).", { exact: false }),
    ).toBeVisible();
    expect(await modelCalls(m2)).toHaveLength(0);

    // The planner is open on this newest answer, with exactly the answer's numbers.
    const planner = openPlanner(log);
    await expect(log.locator('[data-testid="interactive-planner"]:visible')).toHaveCount(1);
    const verdict = planner.getByTestId("interactive-verdict");
    const need = planner.getByTestId("interactive-need");
    const changed = planner.getByTestId("interactive-planner-changed");
    const notice = planner.getByTestId("interactive-planner-notice");
    const asAsked = async () => {
      await expect(verdict).toHaveText("Ruim genoeg: 3 over");
      await expect(need).toHaveText("3 flessen van 75 cl nodig (6 glazen per fles)");
      await expect(planner.getByTestId("interactive-free")).toHaveText(
        "6 flessen vrij om te openen",
      );
      // Every bottle is 75 cl: no sizes, nothing to convert.
      await expect(planner.getByTestId("interactive-formats")).toHaveCount(0);
      await expect(changed).toHaveCount(0);
      await expect(planner.getByText("Glazen per persoon · vuistregel")).toBeVisible();
    };
    await asAsked();
    const people = control(planner, "Personen", "Minder", "Meer");
    const glasses = control(planner, "Glazen per persoon", "Minder", "Meer");
    await expect(people.field).toHaveValue("6");
    await expect(glasses.field).toHaveValue("3");
    await picture(planner, `planner-enough-nl-${size}`);
    await page.screenshot({ path: shot(`planner-page-nl-${size}`), fullPage: true });

    // ---- From here on: not one request to the app's API, not one question to the model. ----
    // The card's links came into view when it opened (collapsed at first, PR B): Next's prefetch of the wine page
    // behind them, its code included, has finished before counting starts.
    await page.waitForLoadState("networkidle");
    const modelBefore = (await modelCalls(tag)).length;
    const requests = watchRequests(page);

    // Keyboard, on the native slider: six more people.
    await people.slider.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
    await expect(people.field).toHaveValue("12");
    await expect(verdict).toHaveText("Precies genoeg");
    await expect(need).toHaveText("6 flessen van 75 cl nodig (6 glazen per fles)");
    await expect(changed).toHaveText("Aangepast · je vraag: 6 personen");
    await picture(planner, `planner-exact-nl-${size}`);

    // The + and − buttons.
    await people.more.click();
    await people.more.click();
    await expect(people.field).toHaveValue("14");
    await expect(verdict).toHaveText("1 fles te weinig");
    await picture(planner, `planner-short-nl-${size}`);
    await people.fewer.click();
    await expect(people.field).toHaveValue("13");
    await expect(need).toHaveText("7 flessen van 75 cl nodig (6 glazen per fles)");

    // Typing; a larger number makes the slider reach that far, and it stays that far until "reset".
    await type(people.field, "20");
    await expect(verdict).toHaveText("4 flessen te weinig");
    await expect(people.slider).toHaveAttribute("max", "24");
    await type(people.field, "100");
    await expect(people.slider).toHaveAttribute("max", "100");
    await people.fewer.click();
    await expect(people.field).toHaveValue("99");
    await expect(people.slider).toHaveAttribute("max", "100");
    await type(people.field, "40");
    await expect(people.slider).toHaveAttribute("max", "100");
    await expect(people.slider).toHaveValue("40");
    await expect(verdict).toHaveText("14 flessen te weinig");
    // Refused: out of range, a Dutch thousand, not whole. The last number stays, and that is said, tied to the
    // field and said once to assistive technology.
    await type(people.field, "600");
    await expect(people.field).toHaveValue("40");
    await expect(notice).toHaveText("Personen: 1 tot 500. 600 valt daarbuiten; ik houd 40 aan.");
    await expect(people.field).toHaveAttribute("aria-invalid", "true");
    await expect(people.field).toHaveAttribute(
      "aria-describedby",
      (await notice.getAttribute("id"))!,
    );
    await expect(log.getByTestId("interactive-status").last()).toHaveText(
      "Personen: 1 tot 500. 600 valt daarbuiten; ik houd 40 aan.",
    );
    await expect(verdict).toHaveText("14 flessen te weinig");
    await expect(need).toHaveText("20 flessen van 75 cl nodig (6 glazen per fles)");
    await expectNoSidewaysScroll(page);
    await type(people.field, "1.000");
    await expect(people.field).toHaveValue("40");
    await expect(notice).toHaveText("Personen: 1 tot 500. 1.000 valt daarbuiten; ik houd 40 aan.");
    await type(people.field, "1,5");
    await expect(people.field).toHaveValue("40");
    await expect(notice).toHaveText(
      "Personen: alleen hele aantallen. 1,5 kan niet; ik houd 40 aan.",
    );
    await type(people.field, "");
    await expect(people.field).toHaveValue("40");
    await type(people.field, "6");
    await expect(notice).toHaveCount(0);
    await expect(people.field).not.toHaveAttribute("aria-invalid", "true");
    await asAsked();

    // Glasses each: keyboard, button, typing (a Dutch comma), out of range.
    await glasses.slider.focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(glasses.field).toHaveValue("2");
    await expect(planner.getByText("vuistregel")).toHaveCount(0);
    await expect(verdict).toHaveText("Ruim genoeg: 4 over");
    await expect(changed).toHaveText("Aangepast · je vraag: 6 personen");
    await glasses.more.click();
    await expect(glasses.field).toHaveValue("2,5");
    await expect(verdict).toHaveText("Ruim genoeg: 3 over");
    // Back at the rule's number: not a change.
    await glasses.more.click();
    await expect(glasses.field).toHaveValue("3");
    await expect(changed).toHaveCount(0);
    await type(glasses.field, "1,5");
    await expect(need).toHaveText("2 flessen van 75 cl nodig (6 glazen per fles)");
    await type(glasses.field, "20");
    await expect(glasses.field).toHaveValue("1,5");
    await expect(notice).toHaveText(
      "Glazen per persoon: 0,5 tot 12. 20 valt daarbuiten; ik houd 1,5 aan.",
    );
    await expect(glasses.field).toHaveAttribute("aria-invalid", "true");
    await expect(verdict).toHaveText("Ruim genoeg: 4 over");

    // Tapping and dragging the slider itself (still reaching 100: it grew, and nothing reset it).
    await tapAt(page, people.slider, 0);
    await expect(people.field).toHaveValue("1");
    await expect(notice).toHaveCount(0);
    await expect(verdict).toHaveText("Ruim genoeg: 5 over");
    await drag(page, people.slider, 0, 1);
    await expect(people.field).toHaveValue("100");
    await expect(verdict).toHaveText("19 flessen te weinig");

    // Said once to assistive technology, after the changes have stopped: the verdict sentence only.
    await expect(log.getByTestId("interactive-status").last()).toHaveText("19 flessen te weinig");
    await expect(planner).toHaveAttribute("aria-live", "off");
    await expectNoSidewaysScroll(page);
    await expect.poll(() => audit(page)).toEqual([]);

    // Back to what was asked; the slider back to its own reach.
    await planner.getByTestId("interactive-planner-reset").click();
    await asAsked();
    await expect(people.field).toHaveValue("6");
    await expect(glasses.field).toHaveValue("3");
    await expect(people.slider).toHaveAttribute("max", "24");
    await expect(log.getByTestId("interactive-status").last()).toHaveText("Ruim genoeg: 3 over");

    requests.stop();
    const modelAfter = (await modelCalls(tag)).length;
    test.info().annotations.push({
      type: "measured",
      description: `during the interactions: ${requests.api().length} requests to /api, ${requests.all.length} other requests, ${requests.prefetches.length} link prefetches, ${modelAfter - modelBefore} model calls`,
    });
    console.log(
      `[planner ${test.info().project.name} ${size}] api requests: ${requests.api().length}, other requests: ${requests.all.length}, link prefetches: ${requests.prefetches.length}, model calls: ${modelAfter - modelBefore}`,
    );
    expect(requests.api()).toEqual([]);
    expect(requests.all).toEqual([]);
    expect(modelAfter - modelBefore).toBe(0);

    // Changed values are not kept: after a reload the kept answer shows the numbers it was given with.
    await type(people.field, "9");
    await expect(verdict).toHaveText("Ruim genoeg: 1 over");
    await page.reload();
    await expect(
      log.getByText("Ruim genoeg: 6 vrij om te openen, 3 nodig (3 over).", { exact: false }),
    ).toBeVisible();
    await expect(log.locator('[data-testid="interactive-planner"]:visible')).toHaveCount(1);
    await asAsked();
    await expect(people.field).toHaveValue("6");
    await expect(log.getByTestId("interactive-counted").last()).toContainText("Geteld");
    expect(await modelCalls(m2)).toHaveLength(0);
    expect((await modelCalls(tag)).length).toBe(modelBefore);
    await expect.poll(() => audit(page)).toEqual([]);
  });

test("mixed sizes, nothing free and a reserved bottle of unknown size; the timeline's year by keyboard, tap and buttons; light and dark", async ({
  page,
  request,
  isMobile,
}) => {
  test.setTimeout(180_000);
  if (isMobile) await page.setViewportSize({ width: 360, height: 740 });
  const size = isMobile ? "360" : "desktop";
  const { email } = await arrive(page, "uxtime");
  const { call } = await apiClient(request, email);
  const ids = await furnish(call);
  const tag = marker();
  const windowed = await addWine(
    call,
    { producer: "Window Estate", name: `Cuvée ${tag}`, year: 2015 },
    [{ quantity: 2 }],
  );
  await addWine(call, { producer: "Mixed Estate", name: "Grand Format", year: 2016 }, [
    { quantity: 1, formatMl: 1500 },
    { quantity: 2, formatMl: 750 },
  ]);
  const kept = await addWine(call, { producer: "Kept Estate", name: "Tout Garde", year: 2017 }, [
    { quantity: 1 },
  ]);
  await call(
    "put",
    `/bottles/${kept.bottleIds[0]}/extras`,
    {
      acquiredHow: null,
      giftFrom: null,
      occasionTitle: "Anniversary",
      occasionOn: new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10),
    },
    200,
  );
  // The first wine gets its AI profile, with a drinking window, on its own page.
  await program(tag, { sequence: [PROFILE] });
  await page.goto(`/cellar/${windowed.vintageId}`);
  await page.getByRole("button", { name: "Tell me about this wine" }).click();
  await expect(page.getByTestId("insight").getByText(PROFILE.summary)).toBeVisible();

  // ---- The timeline, on an answer with cards. ----
  const m1 = marker();
  await program(m1, {
    content: {
      answer: "The Window Estate, or the Tignanello.",
      bottle_refs: [refOf(windowed.vintageId), refOf(ids["Tignanello"]!)],
      verdict: "match",
      buy: [],
      used_taste: false,
    },
  });
  await page.goto("/sommelier");
  const log = page.getByRole("log", { name: "Conversation" });
  await ask(page, `What goes with roast lamb? ${m1}`);
  await expect(log.getByText("or the Tignanello")).toBeVisible();
  const card = log.getByTestId("interactive-wine").filter({ hasText: "Window Estate" });
  // The card is collapsed at first (PR B): its header opens the timeline in place.
  await openCard(card);
  const timeline = card.getByTestId("interactive-window");
  const words = timeline.getByTestId("interactive-window-words");
  const sentence = timeline.getByTestId("interactive-window-position");
  const year = timeline.getByTestId("interactive-window-range");
  const [from, until] = [PROFILE.drink_from_year, PROFILE.drink_until_year];
  await expect(timeline).toHaveAttribute("data-bar", "true");
  await expect(words).toHaveText(`Estimated ±${from}–${until} · AI estimate from the profile`);
  await expect(sentence).toHaveText(`${THIS_YEAR}: within the indicative window`);
  await expect(year).toHaveValue(String(THIS_YEAR));
  await expect(timeline.getByTestId("interactive-window-now-label")).toHaveText("now");
  // On this year the handle stands on the "now" tick, and the tick still shows above and below it (Polish Sprint
  // item 8: it lay wholly under the 28 px handle). The handle is the slider's native thumb, 28 px, centred.
  const tick = (await timeline.getByTestId("interactive-window-now").boundingBox())!;
  const bar = (await year.boundingBox())!;
  const middle = bar.y + bar.height / 2;
  expect(tick.y, "tick above the handle").toBeLessThanOrEqual(middle - 14 - 4);
  expect(tick.y + tick.height, "tick below the handle").toBeGreaterThanOrEqual(middle + 14 + 4);
  // On the reader's own year the slider's value says so.
  await expect(year).toHaveAttribute(
    "aria-valuetext",
    `${THIS_YEAR}: within the indicative window (now)`,
  );
  const toNow = timeline.getByTestId("interactive-window-to-now");
  await expect(toNow).toBeDisabled();

  // As above: the opened card's link prefetch has finished before counting starts.
  await page.waitForLoadState("networkidle");
  const modelBefore = (await modelCalls(tag)).length;
  const requests = watchRequests(page);
  // Keyboard: the arrow keys step a year; End goes to the bar's last year, beyond the window.
  await year.focus();
  await page.keyboard.press("ArrowRight");
  await expect(sentence).toHaveText(`${THIS_YEAR + 1}: within the indicative window`);
  await expect(year).toHaveAttribute(
    "aria-valuetext",
    `${THIS_YEAR + 1}: within the indicative window`,
  );
  await page.keyboard.press("End");
  await expect(sentence).toHaveText(/^\d{4}: after the indicative window$/);
  await picture(timeline, `timeline-bar-after-en-${size}`);
  // A tap on the bar: its first year lies before the window; the middle lies within it.
  await tapAt(page, year, 0);
  await expect(sentence).toHaveText(/^\d{4}: before the indicative window$/);
  await tapAt(page, year, 0.5);
  await expect(sentence).toHaveText(/^\d{4}: within the indicative window$/);
  // The buttons step a year; "Now" goes back to this year.
  await expect(toNow).toBeEnabled();
  await toNow.click();
  await expect(sentence).toHaveText(`${THIS_YEAR}: within the indicative window`);
  await timeline.getByTestId("interactive-window-earlier").click();
  await expect(sentence).toHaveText(`${THIS_YEAR - 1}: within the indicative window`);
  await timeline.getByTestId("interactive-window-later").click();
  await timeline.getByTestId("interactive-window-later").click();
  await expect(sentence).toHaveText(`${THIS_YEAR + 1}: within the indicative window`);
  await toNow.click();
  await expect(year).toHaveValue(String(THIS_YEAR));
  requests.stop();
  const modelAfter = (await modelCalls(tag)).length;
  console.log(
    `[timeline ${test.info().project.name} ${size}] api requests: ${requests.api().length}, other requests: ${requests.all.length}, link prefetches: ${requests.prefetches.length}, model calls: ${modelAfter - modelBefore}`,
  );
  expect(requests.api()).toEqual([]);
  expect(requests.all).toEqual([]);
  expect(modelAfter - modelBefore).toBe(0);

  await expectNoSidewaysScroll(page);
  await expect.poll(() => audit(page)).toEqual([]);
  await picture(timeline, `timeline-bar-light-en-${size}`);
  await page.screenshot({ path: shot(`timeline-page-light-en-${size}`), fullPage: true });
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => audit(page)).toEqual([]);
  await picture(timeline, `timeline-bar-dark-en-${size}`);
  await page.emulateMedia({ colorScheme: "light" });

  // ---- The planner's other states: stock answers that name their wine (the app's own lines, no model). ----
  const planner = openPlanner(log);
  const verdict = planner.getByTestId("interactive-verdict");
  const asked = (await modelCalls(tag)).length;
  await ask(page, "How many bottles of Tout Garde do I need for 4 people?");
  await expect(log.getByText("1 reserved, 0 free to open.", { exact: false })).toBeVisible();
  // The verdict in the answer's own words; that nothing is free beside the need.
  await expect(verdict).toHaveText("2 bottles short");
  await expect(
    log.getByText("2 bottles short: 0 free to open against 2 needed.", { exact: false }),
  ).toBeVisible();
  await expect(planner.getByTestId("interactive-need")).toHaveText(
    "2 bottles of 75 cl needed (6 glasses per bottle)",
  );
  await expect(planner.getByTestId("interactive-free")).toHaveText("No bottles free");
  await picture(planner, `planner-none-free-en-${size}`);

  await ask(page, "How many bottles of Grand Format do I need for 6 people?");
  await expect(log.getByText("0 reserved, 3 free to open.", { exact: false })).toBeVisible();
  // The planner the reader had open stays open (nothing shuts behind their back); the new answer brings its own.
  await expect(log.locator('[data-testid="interactive-planner"]:visible')).toHaveCount(2);
  await expect(verdict).toHaveText("More than enough: 1 to spare");
  // Beside the need, in its unit (75 cl); the bottles themselves second.
  await expect(planner.getByTestId("interactive-free")).toHaveText(
    "Equal to 4 × 75 cl free to open",
  );
  await expect(planner.getByTestId("interactive-formats")).toHaveText(
    "3 bottles: 1 magnum (150 cl), 2 × 75 cl; 3 free to open.",
  );
  // Both were counted by the app: the model was not asked again.
  expect((await modelCalls(tag)).length).toBe(asked);
  await expectNoSidewaysScroll(page);
  await expect.poll(() => audit(page)).toEqual([]);
  await picture(planner, `planner-mixed-formats-light-en-${size}`);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => audit(page)).toEqual([]);
  await picture(planner, `planner-mixed-formats-dark-en-${size}`);
  await page.screenshot({ path: shot(`planner-page-dark-en-${size}`), fullPage: true });
  await page.emulateMedia({ colorScheme: "light" });

  // ---- Kept answers as they may arrive: one bottle reserved, its size not recorded; a window with one year. ----
  const unknownSize = {
    reserved: 1,
    free: 2,
    standardFree: 2,
    standardFreeExact: 2,
    standardFreeMax: 3,
  };
  for (const [key, value] of Object.entries(unknownSize)) {
    await changeKeptAnswer(email, "last", `interactive,wines,0,stock,${key}`, value);
    await changeKeptAnswer(email, "last", `stock,wine,${key}`, value);
  }
  await changeKeptAnswer(email, "last", "stock,enough", { verdict: "short", short: 1, spare: 0 });
  await changeKeptAnswer(email, "first", "interactive,wines,0,drink,until", null);
  await changeKeptAnswer(email, "first", "interactive,wines,1,drink", {
    advice: "unknown",
    phase: "unknown",
    from: null,
    until: null,
    basis: "style",
  });
  await page.reload();
  // After a reload only the newest answer's planner is open.
  await expect(log.locator('[data-testid="interactive-planner"]:visible')).toHaveCount(1);
  await expect(verdict).toHaveText("Possibly 1 bottle short");
  // One verdict, one wording: the answer's own line says it the same way.
  await expect(
    log.getByText("Possibly 1 bottle short: 2 to 3 free to open against 3 needed.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(planner.getByTestId("interactive-free")).toHaveText(
    "Equal to 2 to 3 × 75 cl free to open; I count cautiously with 2",
  );
  await expect(planner.getByTestId("interactive-formats")).toHaveText(
    "3 bottles: 1 magnum (150 cl), 2 × 75 cl; 2 free to open. 1 reserved, size not recorded.",
  );
  // One more guest than the most that may be free could serve: plainly short.
  const people = control(planner, "People", "Fewer", "More");
  await people.more.click();
  await people.more.click();
  await expect(verdict).toHaveText("2 bottles short");
  await planner.getByTestId("interactive-planner-reset").click();
  await expect(verdict).toHaveText("Possibly 1 bottle short");
  await expectNoSidewaysScroll(page);
  await expect.poll(() => audit(page)).toEqual([]);
  await picture(planner, `planner-possibly-short-en-${size}`);

  // One year known: no bar, the words say what is known. None: said, and no year at all. (After the reload the
  // first answer's cards are collapsed again: each is opened first.)
  const windowCard = log
    .getByTestId("interactive-wine")
    .filter({ hasText: "Window Estate" })
    .first();
  await openCard(windowCard);
  const oneSided = windowCard.getByTestId("interactive-window");
  await expect(oneSided).toHaveAttribute("data-bar", "false");
  await expect(oneSided.getByTestId("interactive-window-words")).toHaveText(
    `Estimated from ±${from} · AI estimate from the profile`,
  );
  await expect(oneSided.getByRole("slider")).toHaveCount(0);
  await picture(oneSided, `timeline-one-sided-en-${size}`);
  const tignanelloCard = log
    .getByTestId("interactive-wine")
    .filter({ hasText: "Tignanello" })
    .first();
  await openCard(tignanelloCard);
  const none = tignanelloCard.getByTestId("interactive-window");
  await expect(none).toHaveAttribute("data-bar", "false");
  await expect(none.getByTestId("interactive-window-words")).toHaveText(
    "No drinking window is known for this wine yet",
  );
  await expect(none.getByTestId("interactive-window-position")).toHaveCount(0);
  await picture(none, `timeline-none-en-${size}`);
  await expect.poll(() => audit(page)).toEqual([]);
});
