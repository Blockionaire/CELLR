import { expect, test, type Page } from "@playwright/test";
import { apiClient, arrive, chooseFile, makeJpeg, sql, STACK, wineBody } from "./helpers";
import { uniqueSize } from "./photo-size";

/**
 * Asking for AI consent, clicked through as a person does. The stack gives everyone it signs in a consent
 * (mock-supabase.mjs, `aiConsentOnSignIn`) so that the specs of AI features keep testing those; these specs take it
 * away again first (`forget`) or withdraw it behind the page's back (`withdrawBehind`), and then answer the questions
 * themselves.
 */
const WINE = "Wine recognition and wine information";
const SOMMELIER = "The Sommelier";

const forget = (email: string) =>
  sql(
    "delete from public.ai_consents c using auth.users u where u.id = c.user_id and lower(u.email) = lower($1)",
    [email],
  );

/** A withdrawal from elsewhere (another tab, another device): what the page has cached still says "allowed". */
const withdrawBehind = (email: string, purpose: "wine" | "sommelier") =>
  sql(
    `update public.ai_consents c set withdrawn_at = clock_timestamp(), revision = c.revision + 1
       from auth.users u where u.id = c.user_id and lower(u.email) = lower($1) and c.purpose = $2`,
    [email, purpose],
  );

const stateOf = async (email: string, purpose: "wine" | "sommelier") =>
  (
    await sql<{ given: boolean; withdrawn: boolean }>(
      `select c.given_at is not null as given, c.withdrawn_at is not null as withdrawn
         from public.ai_consents c join auth.users u on u.id = c.user_id
        where lower(u.email) = lower($1) and c.purpose = $2`,
      [email, purpose],
    )
  )[0] ?? null;

async function aWine(request: Parameters<typeof apiClient>[0], email: string) {
  const { call } = await apiClient(request, email);
  const wine = (await call<{ id: string }>("post", "/wines", wineBody, 201)).body;
  await call(
    "post",
    "/bottles",
    { wineId: wine.id, year: 2019, quantity: 1, locationId: null, priceCents: 2000 },
    201,
  );
  const [vintage] = await sql<{ id: string }>(
    "select id from public.wine_vintages where wine_id = $1",
    [wine.id],
  );
  return vintage!.id;
}

test.describe("AI consent", () => {
  test("in the profile: the whole text, Allow and Not now as equals, then Withdraw and Allow again", async ({
    page,
  }) => {
    const { email } = await arrive(page, "consentprofile");
    await forget(email);
    await page.goto("/profile");

    const wine = page.getByTestId("ai-consent-row-wine");
    await expect(wine).toHaveAttribute("data-state", "none");
    await expect(page.getByTestId("ai-consent-text-wine")).toBeVisible();
    await wine.getByRole("button", { name: `Allow: ${WINE}` }).click();
    await expect(wine).toHaveAttribute("data-state", "given");
    // focus stays on the row's next action
    await expect(wine.getByRole("button", { name: `Withdraw: ${WINE}` })).toBeFocused();
    expect(await stateOf(email, "wine")).toEqual({ given: true, withdrawn: false });

    await wine.getByRole("button", { name: `Withdraw: ${WINE}` }).click();
    await expect(wine).toHaveAttribute("data-state", "withdrawn");
    await expect(page.getByTestId("ai-consent-text-wine")).toBeVisible();
    await expect(wine.getByRole("button", { name: `Allow: ${WINE}` })).toBeFocused();
    expect(await stateOf(email, "wine")).toMatchObject({ withdrawn: true });

    await wine.getByRole("button", { name: `Allow: ${WINE}` }).click();
    await expect(wine).toHaveAttribute("data-state", "given");
    expect(await stateOf(email, "wine")).toEqual({ given: true, withdrawn: false });

    const sommelier = page.getByTestId("ai-consent-row-sommelier");
    await expect(sommelier).toHaveAttribute("data-state", "none");
    await sommelier.getByRole("button", { name: `Not now: ${SOMMELIER}` }).click();
    await expect(sommelier).toHaveAttribute("data-state", "withdrawn");
    expect(await stateOf(email, "sommelier")).toEqual({ given: false, withdrawn: true });
  });

  test("on a wine's page: asked at the first profile, Not now leaves a way to allow it, Allow goes on", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "consentwine");
    const vintageId = await aWine(request, email);
    await forget(email);
    await page.goto(`/cellar/${vintageId}`);
    await page.getByRole("button", { name: "Tell me about this wine" }).click();

    const card = page.getByTestId("ai-consent-wine");
    await expect(card).toHaveAttribute("data-state", "none");
    await card.getByRole("button", { name: `Not now: ${WINE}` }).click();
    await expect(card).toHaveAttribute("data-state", "declined");
    await expect(card.getByRole("button", { name: `Allow: ${WINE}` })).toBeFocused();
    expect(await stateOf(email, "wine")).toEqual({ given: false, withdrawn: true });

    await card.getByRole("button", { name: `Allow: ${WINE}` }).click();
    // the choice is said where the card was (focus goes there, a line out of the Tab order), and the profile is
    // asked again
    await expect(page.getByText("Your choice is saved.")).toBeVisible();
    await expect(page.getByText("Your choice is saved.")).toBeFocused();
    expect(await stateOf(email, "wine")).toEqual({ given: true, withdrawn: false });
  });

  test("after adding: the profile button asks when the consent was withdrawn elsewhere, though the page still thought it given", async ({
    page,
    request,
  }) => {
    const { email } = await arrive(page, "consentadded");
    const { call } = await apiClient(request, email);
    await call("post", "/storage", { label: "Wine fridge", kind: "fridge", rows: 3, cols: 4 }, 201);
    await call("post", "/wines", { ...wineBody, producer: "Consent Estate", name: "Added" }, 201);
    const size = await uniqueSize();
    // the label is read; the profile after adding gets no answer, so the button is offered again
    await fetch(`${STACK}/__test/openai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...size,
        content: {
          is_wine_label: true,
          producer: "Consent Estate",
          wine_name: "Added",
          vintage: 2019,
          non_vintage: false,
          wine_type: "white",
          country_code: "FR",
          region: "Burgundy",
          appellation: null,
          grapes: [],
          abv_percent: 12.5,
          volume_ml: 750,
          text_seen: "CONSENT ESTATE ADDED 2019",
          confidence: { producer: "high", wine_name: "high", vintage: "high" },
        },
      }),
    });

    await page.goto("/scan");
    await chooseFile(page.locator('input[type="file"]').first(), {
      name: "IMG_0001.jpg",
      mimeType: "image/jpeg",
      buffer: await makeJpeg(page, { ...size, words: "Consent" }),
    });
    // Each step is waited for by its own sign, not all of them within one expectation's 5 s: from the tap to the button
    // are four rounds of requests, one after the other (the add, the lists read again, the stored profile, then asking
    // for one, in which the AI is asked twice). On a slow runner those together took 5 s.
    const PROFILE = /\/api\/v1\/cellar\/([0-9a-f-]{36})\/insight$/;
    const asks: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && PROFILE.test(r.url())) asks.push(r.url());
    });
    const answered = page.waitForResponse(
      (r) => r.request().method() === "POST" && PROFILE.test(r.url()),
    );
    await page.getByRole("button", { name: /^Add 1 bottle/ }).click();
    await expect(page.getByRole("heading", { name: "Added to your cellar." })).toBeVisible();
    const refused = await answered;
    expect(refused.status()).toBe(503);
    // the claim is given back before the answer, so asking again does not have to wait for it
    expect(
      await sql("select kind from private.ai_spend_claims where vintage_id = $1", [
        PROFILE.exec(refused.url())![1],
      ]),
    ).toEqual([]);
    const added = page.getByTestId("added-profile");
    await expect(added.getByTestId("added-profile-ask")).toBeVisible();
    // one request asked for it: a second one would have waited for the first one's claim
    expect(asks).toHaveLength(1);

    await withdrawBehind(email, "wine");
    await added.getByTestId("added-profile-ask").click();
    // the refusal reads the consent again: the card says no is on record, with the way to allow it
    const card = added.getByTestId("ai-consent-wine");
    await expect(card).toHaveAttribute("data-state", "declined");
    await card.getByRole("button", { name: `Allow: ${WINE}` }).click();
    await expect(added.getByText("Your choice is saved.")).toBeVisible();
    expect(await stateOf(email, "wine")).toEqual({ given: true, withdrawn: false });
  });

  test("a tab still showing someone else: the change is refused, and the tab starts over for who is signed in", async ({
    page,
    context,
  }) => {
    const a = await arrive(page, "consenta");
    await page.goto("/profile");
    const row = page.getByTestId("ai-consent-row-wine");
    await expect(row).toHaveAttribute("data-state", "given");
    await page.evaluate(() => ((window as unknown as { stale?: boolean }).stale = true));

    // someone else signs in, in another tab of the same browser
    await context.clearCookies();
    const other: Page = await context.newPage();
    await arrive(other, "consentb");

    await page.bringToFront();
    // the old tab is either refused (409, "signed in as someone else") or notices on its next read of /me: both
    // drop what it cached and load the page again
    await row
      .getByRole("button", { name: `Withdraw: ${WINE}` })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await expect.poll(() => stillStale(page)).toBe(false);
    // what the first person chose is untouched
    expect(await stateOf(a.email, "wine")).toEqual({ given: true, withdrawn: false });
  });

  test("a tab of someone without consent, after someone who agreed signed in elsewhere: their chat never reaches the AI", async ({
    page,
    context,
    request,
  }) => {
    const mark = () => `zq${Math.random().toString(36).slice(2, 10)}`;
    const calls = async (match: string) =>
      (
        (await (
          await fetch(`${STACK}/__test/openai/calls?match=${encodeURIComponent(match)}`)
        ).json()) as { calls: unknown[] }
      ).calls.length;

    // A has not agreed to the Sommelier: a question is answered from the cellar, without the AI
    const a = await arrive(page, "sommconsenta");
    await forget(a.email);
    await page.goto("/sommelier");
    const earlier = mark();
    await page.getByLabel("Your question").fill(`Anything for tonight ${earlier}?`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText(earlier)).toBeVisible();
    await page.evaluate(() => ((window as unknown as { stale?: boolean }).stale = true));

    // B, who agreed (the stack's consent at sign-in) and has a wine, signs in in another tab of the same browser
    await context.clearCookies();
    const other: Page = await context.newPage();
    const b = await arrive(other, "sommconsentb");
    await aWine(request, b.email);

    // A's tab asks on, its chat so far included: refused (409, someone else), or it notices on its next read of
    // /me first; either way it starts over for B, with nothing of A's
    await page.bringToFront();
    await page
      .getByLabel("Your question")
      .fill(`And for tomorrow ${mark()}?`, { timeout: 5_000 })
      .then(() => page.getByRole("button", { name: "Send" }).click({ timeout: 5_000 }))
      .catch(() => {});
    await expect.poll(() => stillStale(page)).toBe(false);

    // B's own question does reach the stand-in model; A's chat never did
    await other.bringToFront();
    await other.goto("/sommelier");
    const own = mark();
    await other.getByLabel("Your question").fill(`Which bottle tonight ${own}?`);
    await other.getByRole("button", { name: "Send" }).click();
    await expect.poll(() => calls(own)).toBeGreaterThan(0);
    expect(await calls(earlier)).toBe(0);
  });
});

/**
 * The mark a test left on the old tab's page is still there: it has not loaded again. Asked while the page is
 * loading again (the context it was asked in is gone), the answer is "not yet", and the poll asks once more.
 */
const stillStale = (page: Page) =>
  page.evaluate(() => (window as unknown as { stale?: boolean }).stale ?? false).catch(() => true);
