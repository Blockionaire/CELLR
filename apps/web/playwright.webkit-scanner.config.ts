import { devices } from "@playwright/test";
import base from "./playwright.config";

/**
 * Scanner 2.0 on WebKit (Safari's engine), at the iPhone's size:
 * `pnpm exec playwright test -c playwright.webkit-scanner.config.ts`. Needs Playwright's WebKit
 * (`pnpm exec playwright install --with-deps webkit`), which the default run does not install; the same test servers
 * as the main config.
 *
 * Playwright's Linux WebKit applies the app's `upgrade-insecure-requests` to http://localhost, so pages load without
 * their scripts. The scanner specs use four servers and several contexts and pages per test, so instead of a route
 * per context (e2e/hero-art.ts `webkitFriendly`) the browser itself goes through a small forward proxy
 * (e2e/webkit-csp-proxy.mjs) that takes that one directive out of the policy. No spec is changed.
 *
 * This is WebKit on Linux, not Safari on iOS: no camera, no real permission prompts, another storage and media stack.
 */
const PROXY_PORT = 3190;

export default {
  ...base,
  testMatch: [
    /[\\/]e2e[\\/]scanner2(-(placement|recovery|quantities|profiles|photos|security))?\.spec\.ts$/,
  ],
  projects: [
    {
      name: process.env.WEBKIT_PROJECT || "webkit-phone",
      use: {
        ...devices["iPhone 13"],
        browserName: "webkit" as const,
        launchOptions: { proxy: { server: `http://127.0.0.1:${PROXY_PORT}` } },
        ...(process.env.WEBKIT_SW === "block" ? { serviceWorkers: "block" as const } : {}),
      },
    },
  ],
  webServer: [
    ...(base.webServer as NonNullable<typeof base.webServer> & unknown[]),
    {
      command: "node e2e/webkit-csp-proxy.mjs",
      url: `http://127.0.0.1:${PROXY_PORT}/__webkit-csp-proxy`,
      reuseExistingServer: !process.env.CI,
      timeout: 20_000,
      env: { WEBKIT_CSP_PROXY_PORT: String(PROXY_PORT) },
    },
  ],
};
