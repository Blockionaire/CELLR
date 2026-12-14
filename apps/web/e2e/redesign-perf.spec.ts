import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  apiClient,
  APP_URL,
  arrive,
  INTERACTIVE_URL,
  MILESTONE1_URL,
  PREVIEW_URL,
} from "./helpers";
import { bigCellarBackup, seedRedesignCellar, type Seeded } from "./redesign-fixtures";

/**
 * Not a test: the stopwatch and the scales of Redesign 2.0 (docs/sprints/redesign-2/BASELINE.md). It measures the
 * production build against the local stack with synthetic data, and writes what it found as JSON. Nothing is
 * asserted about speed: a later phase compares its own run of this file with the baseline's.
 *
 *   REDESIGN_PERF=1 PERF_OUT=/some/dir pnpm exec playwright test redesign-perf --project=desktop --workers=1
 *
 * PARTS=weight,moves,vitals,interactions,cellars,scanner picks parts; PERF_RUNS (default 5) sets the repeats.
 *
 * These are LAB numbers from one machine: a slowed CPU and a shaped network stand in for a phone. They say whether
 * a change made the same build faster or slower here. They are not what people's phones measure in the field.
 */
test.skip(!process.env.REDESIGN_PERF, "only when asked for (REDESIGN_PERF=1)");
test.describe.configure({ mode: "serial" });
// the scanner part needs a camera: Chromium's test pattern, as in e2e/scan-live.spec.ts
test.use({
  launchOptions: {
    ...(process.env.PLAYWRIGHT_CHROMIUM_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH }
      : {}),
    args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  },
});

const OUT = process.env.PERF_OUT ?? "test-results/redesign-perf";
const RUNS = Number(process.env.PERF_RUNS ?? 5);
const PARTS = process.env.PARTS ? process.env.PARTS.split(",") : null;
const wanted = (part: string) => !PARTS || PARTS.includes(part);

/** A phone's screen. The service worker is kept out: it would answer some requests itself on a second visit. */
const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: "en-US",
  colorScheme: "light" as const,
  serviceWorkers: "block" as const,
};
/** DevTools' request-level shaping, about a slow 4G connection, and a CPU four times slower than this machine's. */
const SLOW = { latencyMs: 150, downKbps: 1600, upKbps: 750, cpu: 4 };

const round = (x: number) => Math.round(x * 10) / 10;
const spread = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    median: round(sorted[Math.floor(sorted.length / 2)] ?? 0),
    min: round(sorted[0] ?? 0),
    max: round(sorted.at(-1) ?? 0),
    runs: xs.map(round),
  };
};
const save = (name: string, data: unknown) => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data, null, 2) + "\n");
};

type Perf = {
  lcp: number;
  lcpWhat: string;
  cls: number;
  fcp: number;
  long: Array<{ start: number; duration: number }>;
  events: Array<{ name: string; duration: number; interaction: number }>;
  marks: Record<string, number>;
  frames: number[];
  recording: boolean;
};

/** Runs in the page before anything else: listens to what the browser reports about paint, shifts, tasks, input. */
function observers(marks: Record<string, string>) {
  const perf: Perf = {
    lcp: 0,
    lcpWhat: "",
    cls: 0,
    fcp: 0,
    long: [],
    events: [],
    marks: {},
    frames: [],
    recording: false,
  };
  (window as unknown as { perf_: Perf }).perf_ = perf;
  const watch = (
    type: string,
    each: (entry: PerformanceEntry & Record<string, unknown>) => void,
    more: Record<string, unknown> = {},
  ) => {
    try {
      new PerformanceObserver((list) =>
        list.getEntries().forEach((e) => each(e as PerformanceEntry & Record<string, unknown>)),
      ).observe({ type, buffered: true, ...more } as PerformanceObserverInit);
    } catch {
      // an entry type this browser does not report
    }
  };
  watch("largest-contentful-paint", (e) => {
    perf.lcp = e.startTime;
    const el = e.element as Element | null;
    perf.lcpWhat = el
      ? `${el.tagName.toLowerCase()}${el.tagName === "IMG" ? "" : ` "${(el.textContent ?? "").trim().slice(0, 40)}"`}`
      : "";
  });
  watch("layout-shift", (e) => {
    if (!e.hadRecentInput) perf.cls += e.value as number;
  });
  watch("paint", (e) => {
    if (e.name === "first-contentful-paint") perf.fcp = e.startTime;
  });
  watch("longtask", (e) => perf.long.push({ start: e.startTime, duration: e.duration }));
  watch(
    "event",
    (e) =>
      perf.events.push({
        name: e.name,
        duration: e.duration,
        interaction: (e.interactionId as number) ?? 0,
      }),
    { durationThreshold: 16 },
  );
  const names = Object.keys(marks);
  if (names.length) {
    const look = () => {
      for (const name of names)
        if (!perf.marks[name] && document.querySelector(marks[name]!))
          perf.marks[name] = performance.now();
    };
    new MutationObserver(look).observe(document, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
  }
}

const perfOf = (page: Page) =>
  page.evaluate(() => {
    const perf = (window as unknown as { perf_: Perf }).perf_;
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return {
      ttfb: nav.responseStart,
      fcp: perf.fcp,
      lcp: perf.lcp,
      lcpWhat: perf.lcpWhat,
      cls: perf.cls,
      // Lighthouse's "total blocking time": what every long task after first paint took beyond 50 ms
      tbt: perf.long
        .filter((t) => t.start >= perf.fcp)
        .reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0),
      longTasks: perf.long.length,
      longestTask: Math.max(0, ...perf.long.map((t) => t.duration)),
      domContentLoaded: nav.domContentLoadedEventEnd,
      load: nav.loadEventEnd,
      htmlEncoded: nav.encodedBodySize,
      htmlDecoded: nav.decodedBodySize,
      domNodes: document.querySelectorAll("*").length,
      heapMb: memory ? memory.usedJSHeapSize / 1_048_576 : 0,
      marks: perf.marks,
    };
  });

async function phone(
  browser: Browser,
  state: Awaited<ReturnType<BrowserContext["storageState"]>> | undefined,
  options: { slow?: boolean; cpu?: boolean; marks?: Record<string, string>; camera?: boolean } = {},
) {
  const context = await browser.newContext({
    ...PHONE,
    ...(state ? { storageState: state } : {}),
    ...(options.camera ? { permissions: ["camera"] } : {}),
  });
  await context.addInitScript(observers, options.marks ?? {});
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  if (options.slow)
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: SLOW.latencyMs,
      downloadThroughput: (SLOW.downKbps * 1000) / 8,
      uploadThroughput: (SLOW.upKbps * 1000) / 8,
    });
  if (options.slow || options.cpu)
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW.cpu });
  return { context, page, cdp };
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
}

let household: { seeded: Seeded; state: Awaited<ReturnType<BrowserContext["storageState"]>> };
async function seededHousehold(page: Page, request: APIRequestContext) {
  household ??= {
    seeded: await seedRedesignCellar(page, request),
    state: await page.context().storageState(),
  };
  return household;
}

const coreRoutes = (s: Seeded) => [
  { name: "home", url: APP_URL + "/" },
  { name: "cellar", url: APP_URL + "/cellar" },
  // the two servers below are the same build with the feature switches production runs (playwright.config.ts)
  { name: "wine-detail", url: MILESTONE1_URL + `/cellar/${s.photo}` },
  { name: "sommelier", url: INTERACTIVE_URL + "/sommelier" },
  { name: "insights", url: APP_URL + "/insights" },
  { name: "scan", url: MILESTONE1_URL + "/scan" },
];
const otherRoutes = [
  { name: "tonight", url: APP_URL + "/tonight" },
  { name: "wishlist", url: APP_URL + "/wishlist" },
  { name: "ratings", url: APP_URL + "/ratings" },
  { name: "taste-profile", url: APP_URL + "/taste-profile" },
  { name: "friends", url: APP_URL + "/friends" },
  { name: "profile", url: APP_URL + "/profile" },
  { name: "cellar-add", url: APP_URL + "/cellar/add" },
  { name: "cellar-history", url: APP_URL + "/cellar/history" },
];

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "the spec makes its own phone; run it once");
});

test("weight: what every route downloads on a first visit", async ({ page, request, browser }) => {
  test.skip(!wanted("weight"));
  test.setTimeout(900_000);
  const { seeded, state } = await seededHousehold(page, request);

  type Weight = { n: number; encoded: number; decoded: number };
  const none = (): Weight => ({ n: 0, encoded: 0, decoded: 0 });
  const add = (w: Weight, r: { encoded: number; decoded: number }) => {
    w.n += 1;
    w.encoded += r.encoded;
    w.decoded += r.decoded;
  };

  async function weigh(url: string, signedIn: boolean) {
    const { context, page: p, cdp } = await phone(browser, signedIn ? state : undefined);
    const seen = new Map<string, { url: string; kind: string; encoded: number; decoded: number }>();
    cdp.on("Network.responseReceived", (e) =>
      seen.set(e.requestId, { url: e.response.url, kind: e.type, encoded: 0, decoded: 0 }),
    );
    cdp.on("Network.dataReceived", (e) => {
      const r = seen.get(e.requestId);
      if (r) r.decoded += e.dataLength;
    });
    cdp.on("Network.loadingFinished", (e) => {
      const r = seen.get(e.requestId);
      if (r) r.encoded = e.encodedDataLength;
    });
    const response = await p.goto(url);
    const html = (await response?.text()) ?? "";
    await settle(p);
    // the scripts the HTML itself names are what the route needs to start; whatever else arrives is asked for later
    // (a part loaded on demand, or the next page fetched ahead because its link is on screen)
    const named = new Set([...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]!));
    const kinds = {
      document: none(),
      scriptNamedInHtml: none(),
      scriptLater: none(),
      stylesheet: none(),
      font: none(),
      image: none(),
      data: none(),
      other: none(),
    };
    const scripts: Record<string, { encoded: number; decoded: number; named: boolean }> = {};
    for (const r of seen.values()) {
      if (!r.url.startsWith("http")) continue;
      const file = new URL(r.url).pathname;
      if (r.kind === "Script") {
        const isNamed = named.has(file) || named.has(file + new URL(r.url).search);
        add(isNamed ? kinds.scriptNamedInHtml : kinds.scriptLater, r);
        scripts[file] = { encoded: r.encoded, decoded: r.decoded, named: isNamed };
      } else if (r.kind === "Document") add(kinds.document, r);
      else if (r.kind === "Stylesheet") add(kinds.stylesheet, r);
      else if (r.kind === "Font") add(kinds.font, r);
      else if (r.kind === "Image") add(kinds.image, r);
      else if (r.kind === "Fetch" || r.kind === "XHR") add(kinds.data, r);
      else add(kinds.other, r);
    }
    const total = none();
    for (const k of Object.values(kinds)) {
      total.n += k.n;
      total.encoded += k.encoded;
      total.decoded += k.decoded;
    }
    const largest = [...seen.values()]
      .filter((r) => r.url.startsWith("http"))
      .sort((a, b) => b.encoded - a.encoded)
      .slice(0, 8)
      .map((r) => ({ file: new URL(r.url).pathname, kind: r.kind, encoded: r.encoded }));
    const facts = await perfOf(p);
    await context.close();
    return { kinds, total, scripts, html, largest, domNodes: facts.domNodes };
  }

  const routes: Record<string, Awaited<ReturnType<typeof weigh>>> = {};
  const app = [...coreRoutes(seeded), ...otherRoutes];
  for (const route of app) routes[route.name] = await weigh(route.url, true);
  routes["sign-in"] = await weigh(APP_URL + "/sign-in", false);
  // /design is open only on a server that declares itself a Vercel preview (phase 2a): the same build, another port
  routes["design"] = await weigh(PREVIEW_URL + "/design", false);

  // shared = the named scripts every signed-in page of the app asks for
  const shared = Object.keys(routes.home!.scripts).filter((file) =>
    app.every((r) => routes[r.name]!.scripts[file]?.named),
  );
  const sharedWeight = none();
  for (const file of shared) add(sharedWeight, routes.home!.scripts[file]!);

  // Does a page carry every translation, or only its own? One plain sentence per namespace, looked for in Home's HTML.
  const messages = JSON.parse(fs.readFileSync(path.resolve("messages/en.json"), "utf8")) as Record<
    string,
    unknown
  >;
  const sample = (node: unknown): string | null => {
    if (typeof node === "string") return /^[A-Za-z ,.]{16,}$/.test(node) ? node : null;
    if (node && typeof node === "object")
      for (const child of Object.values(node)) {
        const found = sample(child);
        if (found) return found;
      }
    return null;
  };
  const namespaces = Object.entries(messages).map(([name, tree]) => ({ name, text: sample(tree) }));
  const testable = namespaces.filter((n) => n.text);
  const inHome = testable.filter((n) => routes.home!.html.includes(n.text!));

  // What the build left on disk, whoever asks for it.
  const onDisk = (ext: string) => {
    const files: Array<{ file: string; raw: number; gzip: number }> = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(ext)) {
          const body = fs.readFileSync(full);
          files.push({
            file: path.relative(".next/static", full),
            raw: body.length,
            gzip: zlib.gzipSync(body).length,
          });
        }
      }
    };
    walk(path.resolve(".next/static"));
    files.sort((a, b) => b.gzip - a.gzip);
    return {
      files: files.length,
      raw: files.reduce((s, f) => s + f.raw, 0),
      gzip: files.reduce((s, f) => s + f.gzip, 0),
      largest: files.slice(0, 15),
    };
  };

  save("weight", {
    note: "bytes; encoded = as sent over the wire (gzip, response headers included), decoded = after unpacking",
    shared: { ...sharedWeight, files: shared },
    routes: Object.fromEntries(
      Object.entries(routes).map(([name, r]) => {
        const own = none();
        for (const [file, s] of Object.entries(r.scripts))
          if (s.named && !shared.includes(file)) add(own, s);
        return [
          name,
          { ...r.kinds, scriptOwn: own, total: r.total, domNodes: r.domNodes, largest: r.largest },
        ];
      }),
    ),
    translations: {
      namespaces: namespaces.length,
      testable: testable.length,
      foundInHomeHtml: inHome.length,
      missingFromHomeHtml: testable.filter((n) => !inHome.includes(n)).map((n) => n.name),
      enJsonBytes: fs.statSync(path.resolve("messages/en.json")).size,
      nlJsonBytes: fs.statSync(path.resolve("messages/nl.json")).size,
    },
    disk: { js: onDisk(".js"), css: onDisk(".css") },
  });
  expect(Object.keys(routes).length).toBe(app.length + 2);
});

test("moves: what going from page to page downloads after the first one", async ({
  page,
  request,
  browser,
}) => {
  test.skip(!wanted("moves"));
  test.setTimeout(300_000);
  const { seeded, state } = await seededHousehold(page, request);
  // one server for the whole walk, the one with the feature switches production runs
  const { context, page: p, cdp } = await phone(browser, state);
  type Seen = { kind: string; encoded: number; decoded: number };
  const seen = new Map<string, Seen>();
  cdp.on("Network.responseReceived", (e) =>
    seen.set(e.requestId, { kind: e.type, encoded: 0, decoded: 0 }),
  );
  cdp.on("Network.dataReceived", (e) => {
    const r = seen.get(e.requestId);
    if (r) r.decoded += e.dataLength;
  });
  cdp.on("Network.loadingFinished", (e) => {
    const r = seen.get(e.requestId);
    if (r) r.encoded = e.encodedDataLength;
  });
  /** What arrived since the last count: the page's own data and the pages fetched ahead, and everything else. */
  const count = () => {
    const sum = (rs: Seen[]) => ({
      n: rs.length,
      encoded: rs.reduce((s, r) => s + r.encoded, 0),
      decoded: rs.reduce((s, r) => s + r.decoded, 0),
    });
    const all = [...seen.values()];
    seen.clear();
    return {
      data: sum(all.filter((r) => r.kind === "Fetch" || r.kind === "XHR")),
      rest: sum(all.filter((r) => r.kind !== "Fetch" && r.kind !== "XHR")),
    };
  };

  await p.goto(MILESTONE1_URL + "/");
  await settle(p);
  const steps: Record<string, ReturnType<typeof count>> = { "first page: home": count() };
  const walk: Array<[string, string]> = [
    ["home to a wine", `/cellar/${seeded.photo}`],
    ["wine to cellar (tab)", "/cellar"],
    ["cellar to another wine", `/cellar/${seeded.plain}`],
    ["wine to scan (tab)", "/scan"],
    ["scan to sommelier (tab)", "/sommelier"],
    ["sommelier to profile (tab)", "/profile"],
    ["profile to wishlist", "/wishlist"],
    ["wishlist to tonight", "/tonight"],
    ["tonight to home (tab)", "/"],
  ];
  for (const [name, to] of walk) {
    await p.evaluate(
      (href) =>
        (window as unknown as { next: { router: { push: (h: string) => void } } }).next.router.push(
          href,
        ),
      to,
    );
    await p.waitForURL((url) => url.pathname === to);
    await settle(p);
    steps[name] = count();
  }
  await context.close();
  save("moves", {
    note: "bytes; data = what the app fetched itself (the page moved to, and pages fetched ahead), rest = pictures, scripts and styles; encoded = as sent, decoded = unpacked",
    steps,
  });
  expect(Object.keys(steps).length).toBe(walk.length + 1);
});

test("vitals: first paint, largest paint and layout shift of the six core screens", async ({
  page,
  request,
  browser,
}) => {
  test.skip(!wanted("vitals"));
  test.setTimeout(3_600_000);
  const { seeded, state } = await seededHousehold(page, request);
  const result: Record<string, Record<string, unknown>> = {};
  for (const profile of ["slow-phone", "unshaped"] as const) {
    result[profile] = {};
    for (const route of coreRoutes(seeded)) {
      const runs: Array<Awaited<ReturnType<typeof perfOf>>> = [];
      for (let i = 0; i < RUNS; i++) {
        const { context, page: p } = await phone(browser, state, {
          slow: profile === "slow-phone",
        });
        await p.goto(route.url, { timeout: 120_000 });
        await settle(p);
        runs.push(await perfOf(p));
        await context.close();
      }
      result[profile]![route.name] = {
        ttfb: spread(runs.map((r) => r.ttfb)),
        fcp: spread(runs.map((r) => r.fcp)),
        lcp: spread(runs.map((r) => r.lcp)),
        lcpWhat: [...new Set(runs.map((r) => r.lcpWhat))],
        cls: {
          median: [...runs.map((r) => r.cls)].sort((a, b) => a - b)[Math.floor(RUNS / 2)],
          runs: runs.map((r) => Math.round(r.cls * 10_000) / 10_000),
        },
        tbt: spread(runs.map((r) => r.tbt)),
        longestTask: spread(runs.map((r) => r.longestTask)),
        load: spread(runs.map((r) => r.load)),
      };
    }
  }
  save("vitals", {
    note: "milliseconds since navigation start; cls is unitless; a fresh browser profile for every run",
    slowPhone: SLOW,
    runs: RUNS,
    ...result,
  });
});

/** One action, and what the browser reports about it: the slowest input event (to the next paint) and long tasks. */
async function timed(page: Page, act: () => Promise<unknown>, arrived?: () => Promise<unknown>) {
  await page.evaluate(() => {
    const perf = (window as unknown as { perf_: Perf }).perf_;
    perf.events.length = 0;
    perf.long.length = 0;
  });
  const start = Date.now();
  await act();
  if (arrived) await arrived();
  const wall = Date.now() - start;
  await page.waitForTimeout(700);
  return page.evaluate((wallMs) => {
    const perf = (window as unknown as { perf_: Perf }).perf_;
    return {
      // 0 = quicker than the 16 ms below which the browser does not report an event
      event: Math.max(0, ...perf.events.filter((e) => e.interaction).map((e) => e.duration)),
      blocking: perf.long.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0),
      // act + arrive as the test saw it: includes the test's own round trips, so read it as an upper bound
      wall: wallMs,
    };
  }, wall);
}
type Timed = Awaited<ReturnType<typeof timed>>;
const timings = (runs: Timed[]) => ({
  eventMs: spread(runs.map((r) => r.event)),
  blockingMs: spread(runs.map((r) => r.blocking)),
  wallMs: spread(runs.map((r) => r.wall)),
});

test("interactions: how long the everyday taps take on a slowed CPU", async ({
  page,
  request,
  browser,
}) => {
  test.skip(!wanted("interactions"));
  test.setTimeout(1_800_000);
  const { state } = await seededHousehold(page, request);
  const taken: Record<string, Timed[]> = {};
  const note = (name: string, t: Timed) => (taken[name] ??= []).push(t);

  for (let i = 0; i < RUNS; i++) {
    const { context, page: p } = await phone(browser, state, { cpu: true });
    await p.goto(APP_URL + "/cellar");
    await expect(p.locator("article").first()).toBeVisible();
    await settle(p);
    const nav = p.getByRole("navigation", { name: "Main" });

    const list = p.getByRole("radio", { name: "List" });
    note(
      "cellar: grid to list",
      await timed(
        p,
        () => list.click(),
        () => expect(list).toHaveAttribute("aria-checked", "true"),
      ),
    );
    const grid = p.getByRole("radio", { name: "Grid" });
    note(
      "cellar: list to grid",
      await timed(
        p,
        () => grid.click(),
        () => expect(grid).toHaveAttribute("aria-checked", "true"),
      ),
    );
    const sheet = p.getByRole("dialog", { name: "Filter and sort" });
    note(
      "cellar: open the filter sheet",
      await timed(
        p,
        () => p.getByRole("button", { name: /^Filter/ }).click(),
        () => expect(sheet).toBeVisible(),
      ),
    );
    note(
      "filter: choose a chip",
      await timed(p, () => sheet.getByRole("button", { name: /^Red \d+$/ }).click()),
    );
    note(
      "filter: show the result",
      await timed(
        p,
        () => sheet.getByRole("button", { name: /^Show \d+ wines?$/ }).click(),
        () => expect(sheet).toBeHidden(),
      ),
    );
    note(
      "cellar: card to wine page",
      await timed(
        p,
        () => p.locator("article a").first().click(),
        async () => {
          await p.waitForURL(/\/cellar\/[0-9a-f-]{36}/);
          await expect(p.getByRole("heading", { level: 1 })).toBeVisible();
        },
      ),
    );
    note(
      "nav: wine page to Cellar",
      await timed(
        p,
        () => nav.getByRole("link", { name: "Cellar" }).click(),
        () => expect(p.locator("article").first()).toBeVisible(),
      ),
    );
    note(
      "nav: Cellar to Home",
      await timed(
        p,
        () => nav.getByRole("link", { name: "Home" }).click(),
        () => p.waitForURL((url) => url.pathname === "/"),
      ),
    );
    note(
      "nav: Home to Sommelier",
      await timed(
        p,
        () => nav.getByRole("link", { name: "Sommelier" }).click(),
        () => expect(p.getByLabel("Your question")).toBeVisible(),
      ),
    );
    await p.getByLabel("Your question").fill("Which bottle should I open with steak tonight?");
    // the answer itself comes from the local stack's stand-in model: only the tap is the app's own work
    note(
      "sommelier: send a question",
      await timed(p, () => p.getByRole("button", { name: "Send" }).click()),
    );
    await context.close();
  }
  save("interactions", {
    note: "eventMs = slowest input event of the action, from the tap to the next paint, as the browser reports it (8 ms steps, 0 = under 16 ms); blockingMs = long-task time beyond 50 ms; wallMs = until the result was on screen, as the test saw it",
    cpuSlowdown: SLOW.cpu,
    runs: RUNS,
    actions: Object.fromEntries(Object.entries(taken).map(([name, runs]) => [name, timings(runs)])),
  });
});

/** Scrolls the page at a steady 2,400 px a second and reports how evenly frames came. */
async function scroll(page: Page, cdp: Awaited<ReturnType<typeof phone>>["cdp"]) {
  await page.evaluate(() => {
    const perf = (window as unknown as { perf_: Perf }).perf_;
    perf.frames = [];
    perf.long.length = 0;
    perf.recording = true;
    const tick = (t: number) => {
      if (!perf.recording) return;
      perf.frames.push(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // A wheel gesture: it scrolls on the compositor as a finger does. (A synthetic touch swipe does not move the page
  // in this emulated phone, so it cannot be used.) To the end of the page, or 12,000 px, whichever comes first.
  const room = await page.evaluate(
    () => document.documentElement.scrollHeight - window.innerHeight,
  );
  await cdp.send("Input.synthesizeScrollGesture", {
    x: 195,
    y: 600,
    yDistance: -Math.min(room, 12_000),
    speed: 2_400,
    gestureSourceType: "mouse",
  });
  return page.evaluate(() => {
    const perf = (window as unknown as { perf_: Perf }).perf_;
    perf.recording = false;
    const gaps = perf.frames.slice(1).map((t, i) => t - perf.frames[i]!);
    const sorted = [...gaps].sort((a, b) => a - b);
    return {
      scrolledTo: Math.round(window.scrollY),
      frames: gaps.length,
      medianGap: sorted[Math.floor(sorted.length / 2)] ?? 0,
      p95Gap: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
      longestGap: sorted.at(-1) ?? 0,
      // at 60 frames a second a frame is 16.7 ms: a gap over 33.4 ms means at least one frame was not drawn
      missed: gaps.filter((g) => g > 33.4).length,
      over50: gaps.filter((g) => g > 50).length,
      blocking: perf.long.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0),
    };
  });
}
type Scroll = Awaited<ReturnType<typeof scroll>>;
const scrolls = (runs: Scroll[]) => ({
  scrolledTo: runs.map((r) => r.scrolledTo),
  frames: spread(runs.map((r) => r.frames)),
  medianGapMs: spread(runs.map((r) => r.medianGap)),
  p95GapMs: spread(runs.map((r) => r.p95Gap)),
  longestGapMs: spread(runs.map((r) => r.longestGap)),
  missedFrames: spread(runs.map((r) => r.missed)),
  gapsOver50ms: spread(runs.map((r) => r.over50)),
  blockingMs: spread(runs.map((r) => r.blocking)),
});

for (const bottles of [500, 2000]) {
  test(`cellars: a cellar of ${bottles} bottles on a slowed CPU`, async ({
    page,
    request,
    browser,
  }) => {
    test.skip(!wanted("cellars"));
    test.setTimeout(1_800_000);
    const { email } = await arrive(page, `redesignperf${bottles}`);
    const { call } = await apiClient(request, email);
    const imported = await call<{ written: { bottles: number } }>(
      "post",
      "/import/wijnkelder",
      { backup: bigCellarBackup(bottles), dryRun: false },
      200,
    );
    expect(imported.body.written.bottles).toBe(bottles);
    const state = await page.context().storageState();

    const runs = Math.min(RUNS, 3);
    const loads: Array<Awaited<ReturnType<typeof perfOf>> & { cards: number }> = [];
    const grid: Scroll[] = [];
    const list: Scroll[] = [];
    const toList: Timed[] = [];
    const typing: Timed[] = [];
    let rows = 0;
    for (let i = 0; i < runs; i++) {
      const {
        context,
        page: p,
        cdp,
      } = await phone(browser, state, { cpu: true, marks: { firstCard: "article" } });
      await p.goto(APP_URL + "/cellar", { timeout: 120_000 });
      await expect(p.locator("article").first()).toBeVisible({ timeout: 60_000 });
      await settle(p);
      loads.push({ ...(await perfOf(p)), cards: await p.locator("article").count() });
      grid.push(await scroll(p, cdp));

      await p.evaluate(() => window.scrollTo(0, 0));
      const radio = p.getByRole("radio", { name: "List" });
      toList.push(
        await timed(
          p,
          () => radio.click(),
          () => expect(radio).toHaveAttribute("aria-checked", "true"),
        ),
      );
      rows = await p.locator("article").count();
      list.push(await scroll(p, cdp));

      await p.evaluate(() => window.scrollTo(0, 0));
      const search = p.getByLabel("Search your cellar");
      await search.click();
      typing.push(await timed(p, () => search.pressSequentially("Barolo 1", { delay: 120 })));
      await context.close();
    }
    save(`cellar-${bottles}`, {
      note: "milliseconds unless named otherwise; the wines are generated (e2e/redesign-fixtures.ts)",
      bottles,
      cpuSlowdown: SLOW.cpu,
      runs,
      load: {
        cardsInGrid: loads[0]!.cards,
        rowsInList: rows,
        domNodes: loads[0]!.domNodes,
        htmlEncodedBytes: loads[0]!.htmlEncoded,
        htmlDecodedBytes: loads[0]!.htmlDecoded,
        heapMb: spread(loads.map((l) => l.heapMb)),
        ttfb: spread(loads.map((l) => l.ttfb)),
        fcp: spread(loads.map((l) => l.fcp)),
        firstCard: spread(loads.map((l) => l.marks.firstCard ?? 0)),
        lcp: spread(loads.map((l) => l.lcp)),
        tbt: spread(loads.map((l) => l.tbt)),
        longestTask: spread(loads.map((l) => l.longestTask)),
      },
      scrollGrid: scrolls(grid),
      gridToList: timings(toList),
      scrollList: scrolls(list),
      typingInSearch: timings(typing),
    });
  });
}

test("scanner: how soon the camera is live and the shutter is there", async ({
  page,
  request,
  browser,
}) => {
  test.skip(!wanted("scanner"));
  test.setTimeout(900_000);
  const { state } = await seededHousehold(page, request);
  const result: Record<string, unknown> = {};
  for (const profile of ["slow-phone", "unshaped"] as const) {
    const shutter: number[] = [];
    const live: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      const { context, page: p } = await phone(browser, state, {
        slow: profile === "slow-phone",
        camera: true,
        marks: { shutter: '[data-testid="shutter"]', live: '[data-state="live"]' },
      });
      await p.goto(MILESTONE1_URL + "/scan", { timeout: 120_000 });
      await expect(p.getByLabel("Camera view")).toHaveAttribute("data-state", "live", {
        timeout: 60_000,
      });
      await expect(p.getByTestId("shutter")).toBeVisible();
      const marks = (await perfOf(p)).marks;
      shutter.push(marks.shutter ?? 0);
      live.push(marks.live ?? 0);
      await context.close();
    }
    result[profile] = { shutterInPage: spread(shutter), cameraLive: spread(live) };
  }
  save("scanner", {
    note: "milliseconds since navigation start; the camera is Chromium's test pattern, so the device's own start-up time is not in here",
    slowPhone: SLOW,
    runs: RUNS,
    ...result,
  });
});
