import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, type BrowserContextOptions, type LaunchOptions } from "@playwright/test";

/**
 * `test`, with one more choice: `test.use({ deviceFiles: true })` for a test that looks at a photo the scanner keeps
 * on the device (a file in IndexedDB).
 *
 * In Chromium it changes nothing. In WebKit the page of such a test comes from a browser with a profile on disk
 * instead of Playwright's usual context, because that one is a private window, and a private WebKit window keeps no
 * files in IndexedDB: the batch is stored, its photos are not (0 where the test expects 1), and the app behaves as it
 * does in a private window (docs/sprints/scanner-2/REPORT-A2.md §7). The profile is a new, empty folder for each test,
 * removed afterwards, so a test still starts with nothing and leaves nothing: what it gains is only that files can be
 * kept, as on a phone. Everything else (the phone's size and touch, the address, the proxy, no service worker) is
 * taken from the project as it is.
 */
export const test = base.extend<{ deviceFiles: boolean }>({
  deviceFiles: [false, { option: true }],
  // (`provide`, not Playwright's usual `use`: the lint rule for React hooks takes that name for one)
  context: async ({ context, deviceFiles, browserName, playwright }, provide, testInfo) => {
    if (!deviceFiles || browserName !== "webkit") return provide(context);
    const { launchOptions, ...options } = testInfo.project.use as BrowserContextOptions & {
      launchOptions?: LaunchOptions;
      headless?: boolean;
    };
    const profile = await mkdtemp(join(tmpdir(), "cellr-webkit-profile-"));
    const persistent = await playwright.webkit.launchPersistentContext(profile, {
      ...launchOptions,
      ...options,
    });
    try {
      await provide(persistent);
    } finally {
      await persistent.close();
      await rm(profile, { recursive: true, force: true, maxRetries: 3 });
    }
  },
});

export { expect } from "@playwright/test";
