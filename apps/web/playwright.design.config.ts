import { defineConfig } from "@playwright/test";

/**
 * Visual regression of the design system gallery (/design), and nothing else. A config of its own, beside
 * playwright.config.ts, because it needs so little: one copy of the production build and a browser. No database, no
 * local stack, no account, no secrets: /design is a static page of components and made-up bottles, open only in
 * development and on a Vercel preview that set DESIGN_GALLERY=1 (never in production; this server declares itself
 * such a preview).
 *
 *   pnpm --filter @cellr/web design:visual            compare with the pictures in e2e-design/__screenshots__
 *   pnpm --filter @cellr/web design:visual:update     take them anew (review every changed picture before committing)
 *
 * How to read a failure and when a picture may change: docs/sprints/redesign-2/VISUAL-REGRESSION.md.
 */
const PORT = 3110;
// As in playwright.config.ts: the sandbox ships Chromium at a fixed path; CI lets Playwright find its own.
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

// Chromium on Linux takes its text hinting and sub-pixel settings from the machine's fontconfig, so the same build
// draws the same font differently on two machines. These switch both off, which makes the text of a picture depend
// on the browser and the web fonts only.
const BROWSER_ARGS = ["--no-sandbox", "--font-render-hinting=none", "--disable-lcd-text"];

export default defineConfig({
  testDir: "./e2e-design",
  outputDir: "./test-results/design",
  // one picture per name, whatever machine took it: CI and a laptop compare with the same files
  snapshotPathTemplate: "{testDir}/__screenshots__/{projectName}/{arg}{ext}",
  fullyParallel: true,
  // a picture that differs is not retried into green
  retries: 0,
  // CI never writes a picture: a missing one fails there instead of being accepted silently
  updateSnapshots: process.env.CI ? "none" : "missing",
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report-design" }]]
    : [["list"]],
  expect: {
    toHaveScreenshot: {
      animations: "disabled",
      caret: "hide",
      // Two machines never draw text exactly alike (a browser build apart, a different rasteriser). A colour, a
      // radius, a shadow or a spacing that changes moves far more than this.
      threshold: 0.2,
      maxDiffPixelRatio: 0.01,
    },
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "off",
    locale: "en-US",
    timezoneId: "Europe/Amsterdam",
    reducedMotion: "reduce",
    launchOptions: executablePath ? { executablePath, args: BROWSER_ARGS } : { args: BROWSER_ARGS },
  },
  projects: [
    {
      name: "phone",
      use: {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 1,
        isMobile: true,
        hasTouch: true,
      },
    },
    { name: "desktop", use: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 } },
  ],
  webServer: {
    command: `pnpm exec next start -p ${PORT}`,
    url: `http://localhost:${PORT}/manifest.webmanifest`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      // Names a backend that is not there: nothing on /design asks for one, and a signed-out visit never calls it.
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_localstack_0000000000",
      DESIGN_GALLERY: "1",
      // The prototypes open only where the app can tell it is a preview (lib/cellar-gallery-gate.ts): this server
      // says what Vercel says on a preview deployment, as the one in playwright.config.ts does.
      VERCEL: "1",
      VERCEL_ENV: "preview",
    },
  },
});
