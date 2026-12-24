import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  APP_URL,
  audit,
  codeFor,
  failOnMissingTranslation,
  PUBLISHABLE_KEY,
  STACK,
} from "./helpers";

/**
 * The robot check before a sign-in code (Cloudflare Turnstile, docs/OPEN-SIGNUP.md section 6).
 *
 * The default server has no site key: that is how CELLR ships, and nothing of Cloudflare may show there. A copy of the
 * same build with Cloudflare's public test key is started here, for these tests only. Cloudflare itself is never
 * reached: its script is answered by a small stand-in with the same interface. The local stack's fake Auth demands a
 * token, once each, for addresses that start with "robotcheck-", as Supabase does with its CAPTCHA setting on.
 */
const TEST_SITE_KEY = "1x00000000000000000000AA";
const CLOUDFLARE = "https://challenges.cloudflare.com/**";

type Mood = "passes" | "asks";

/** Turnstile's script as our page uses it: render() with callbacks, then the onload callback our page named. */
const turnstile = (mood: Mood) => `
  window.turnstile = {
    render: function (target, options) {
      var pass = function () { options.callback("good-" + crypto.randomUUID()); };
      if (${JSON.stringify(mood)} === "passes") setTimeout(pass, 50);
      else setTimeout(function () {
        var box = document.createElement("button");
        box.textContent = "I am a person";
        box.addEventListener("click", pass);
        document.querySelector(target).appendChild(box);
        options["before-interactive-callback"]();
      }, 50);
      return "widget";
    }
  };
  window.cellrRobotCheck();
`;
const cloudflare = (page: Page, mood: Mood) =>
  page.route(CLOUDFLARE, (route) =>
    route.fulfill({ contentType: "text/javascript", body: turnstile(mood) }),
  );

/** What each request for a code carried. */
function codeRequests(page: Page) {
  const sent: { captchaToken?: string }[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/auth/otp/request")) sent.push(request.postDataJSON());
  });
  return sent;
}

const address = () =>
  `robotcheck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}@example.test`;

async function askForCode(page: Page, email: string) {
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send me a code" }).click();
}
const codeAsked = (page: Page) =>
  expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

test.describe("with a site key", () => {
  // one server for the file in each project, so its tests stay in one worker
  test.describe.configure({ mode: "default" });

  let server: ChildProcess;
  let url: string;

  test.beforeAll(async ({}, info) => {
    const port = 3110 + info.parallelIndex;
    url = `http://localhost:${port}`;
    const app = path.resolve(info.config.rootDir, "..");
    server = spawn(
      process.execPath,
      [path.join(app, "node_modules/next/dist/bin/next"), "start", "-p", String(port)],
      {
        cwd: app,
        stdio: "ignore",
        env: {
          ...process.env,
          NEXT_PUBLIC_SUPABASE_URL: STACK,
          NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
          SUPABASE_SERVICE_ROLE_KEY: "sb_secret_localstack_00000000000000",
          CELLR_TURNSTILE_SITE_KEY: TEST_SITE_KEY,
          // as in playwright.config.ts: the approved profile's value reaches no server
          E2E_PRODUCTION_PROFILE: "",
        },
      },
    );
    await expect
      .poll(
        () =>
          fetch(`${url}/api/v1/auth/check`).then(
            (r) => r.status,
            () => 0,
          ),
        { timeout: 40_000 },
      )
      .toBe(200);
  });
  test.afterAll(() => {
    server?.kill();
  });

  test("a code is asked for with a fresh token every time, and nobody sees a check", async ({
    page,
  }) => {
    failOnMissingTranslation(page);
    await cloudflare(page, "passes");
    const sent = codeRequests(page);
    const email = address();
    await page.goto(`${url}/sign-in`);
    // nothing of the check before somebody asks for a code
    await expect(page.locator("iframe")).toHaveCount(0);

    await askForCode(page, email);
    await codeAsked(page);
    await expect(page.locator("iframe")).toHaveCount(0);

    // the fake Auth refuses a token it has seen, so a second code proves a second token
    await page.getByRole("button", { name: "Use a different email" }).click();
    await askForCode(page, email);
    await codeAsked(page);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.captchaToken).toMatch(/^good-/);
    expect(sent[1]!.captchaToken).toMatch(/^good-/);
    expect(sent[1]!.captchaToken).not.toBe(sent[0]!.captchaToken);

    // typing the code asks no check
    await page.getByLabel("6-digit code").fill(await codeFor(email));
    await expect(page.getByTestId("pin-offer")).toBeVisible();
  });

  test("when Cloudflare wants something of the person, the box shows, says so, and can be left", async ({
    page,
  }) => {
    failOnMissingTranslation(page);
    await cloudflare(page, "asks");
    const sent = codeRequests(page);
    await page.goto(`${url}/sign-in`);
    await askForCode(page, address());

    const says = page.getByText("Cloudflare wants to be sure you're not a robot.");
    await expect(says).toBeVisible();
    const box = page
      .frameLocator('iframe[title="Robot check"]')
      .getByRole("button", { name: "I am a person" });
    await expect(box).toBeVisible();
    expect(await audit(page)).toEqual([]);

    // left: no code is asked for, and no error is shown for something the person chose
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(says).toHaveCount(0);
    expect(sent).toHaveLength(0);

    await page.getByRole("button", { name: "Send me a code" }).click();
    await box.click();
    await codeAsked(page);
    expect(sent).toHaveLength(1);
  });

  test("a check that cannot load is said in words, and trying again works", async ({ page }) => {
    failOnMissingTranslation(page);
    await page.route(CLOUDFLARE, (route) => route.abort());
    const sent = codeRequests(page);
    await page.goto(`${url}/sign-in`);
    await askForCode(page, address());
    await expect(page.getByText("We couldn't check that you're not a robot")).toBeVisible();
    expect(sent).toEqual([{ email: expect.any(String) }]);

    await page.unroute(CLOUDFLARE);
    await cloudflare(page, "passes");
    await page.getByRole("button", { name: "Send me a code" }).click();
    await codeAsked(page);
  });

  test("Cloudflare is allowed on the check's own page only", async ({ request }) => {
    const check = await request.get(`${url}/api/v1/auth/robot-check`);
    expect(check.status()).toBe(200);
    expect(check.headers()["content-security-policy"]).toContain(
      "frame-src https://challenges.cloudflare.com",
    );
    expect(check.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
    const signIn = await request.get(`${url}/sign-in`);
    expect(signIn.headers()["content-security-policy"]).not.toContain("cloudflare");
  });
});

test("without a site key nothing of the check exists, and a code is asked for as before", async ({
  page,
  request,
}) => {
  const cloudflareAsked: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("cloudflare")) cloudflareAsked.push(r.url());
  });
  const sent = codeRequests(page);
  await page.goto(`${APP_URL}/sign-in`);
  const email = `no-${address()}`;
  await askForCode(page, email);
  await codeAsked(page);
  expect(sent).toEqual([{ email }]);
  expect(cloudflareAsked).toEqual([]);

  expect(await (await request.get(`${APP_URL}/api/v1/auth/check`)).json()).toMatchObject({
    check: null,
  });
  expect((await request.get(`${APP_URL}/api/v1/auth/robot-check`)).status()).toBe(404);
});
