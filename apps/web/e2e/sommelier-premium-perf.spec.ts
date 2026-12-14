import fs from "node:fs";
import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { apiClient, arrive, CONVERSATIONS_URL, sessionToken, sql } from "./helpers";
import {
  askAt,
  DEFAULT_URL,
  furnish,
  marker,
  modelCalls,
  program,
  refOf,
} from "./sommelier-v1plus";

/**
 * Not a test: the stopwatch of Sommelier Premium (docs/sprints/sommelier-premium/PERFORMANCE-AND-COST.md). It
 * measures the production build against the local stack with synthetic data and writes what it found as JSON.
 * Nothing is asserted about speed.
 *
 *   SOMMELIER_PERF=1 PERF_OUT=/some/dir pnpm exec playwright test sommelier-premium-perf --project=desktop --workers=1
 *
 * LAB numbers from one machine: a shaped network and a slowed CPU stand in for a phone. They compare the screen
 * with the switch `sommelier_conversations` off and on, in the same build, on the same machine. They are not what
 * people's phones measure in the field.
 */
test.skip(!process.env.SOMMELIER_PERF, "only when asked for (SOMMELIER_PERF=1)");
test.describe.configure({ mode: "serial" });

const OUT = process.env.PERF_OUT ?? "test-results/sommelier-premium-perf";
const RUNS = Number(process.env.PERF_RUNS ?? 5);
const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: "en-US",
  serviceWorkers: "block" as const,
};
/** About a slow 4G connection, and a CPU four times slower than this machine's. */
const SLOW = { latencyMs: 150, downKbps: 1600, upKbps: 750, cpu: 4 };

const round = (x: number) => Math.round(x * 10) / 10;
const spread = (xs: number[]) => {
  const sorted = [...xs].sort((a, b) => a - b);
  return {
    median: round(sorted[Math.floor(sorted.length / 2)] ?? 0),
    min: round(sorted[0] ?? 0),
    max: round(sorted.at(-1) ?? 0),
  };
};
const results: Record<string, unknown> = {};
test.afterAll(() => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, "sommelier-premium-perf.json"), JSON.stringify(results, null, 2));
});

async function shaped(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: SLOW.latencyMs,
    downloadThroughput: (SLOW.downKbps * 1024) / 8,
    uploadThroughput: (SLOW.upKbps * 1024) / 8,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW.cpu });
  return cdp;
}

/** A signed-in person with a furnished cellar and `conversations` conversations, the first of `exchanges`. */
async function seeded(
  browser: Browser,
  request: Parameters<typeof apiClient>[0],
  base: string,
  conversations: number,
  exchanges: number,
) {
  const context = await browser.newContext({ ...PHONE, baseURL: base });
  const page = await context.newPage();
  const { email } = await arrive(page, "perf");
  const ids = await furnish((await apiClient(request, email)).call);
  const token = await sessionToken(email);
  const m = marker();
  await program(m, {
    content: {
      answer:
        "Open the Pavillon Rouge tonight: it is at its best now, and its freshness carries the dish. Decant it for half an hour and serve it a little under room temperature.",
      bottle_refs: [refOf(ids["Pavillon Rouge"]!)],
    },
  });
  let long: string | undefined;
  if (base === CONVERSATIONS_URL) {
    for (let c = 0; c < conversations; c++) {
      let id: string | undefined;
      for (let i = 0; i < (c === 0 ? exchanges : 1); i++) {
        const reply = (await askAt(request, base, token, `Conversation ${c} question ${i} ${m}`, {
          questionId: crypto.randomUUID(),
          ...(id ? { conversationId: id } : {}),
        })) as { saved: { conversationId: string } | null };
        id = reply.saved!.conversationId;
      }
      if (c === 0) long = id;
    }
  } else {
    // The one kept conversation, as long as the history's open one.
    for (let i = 0; i < exchanges; i++)
      await askAt(request, base, token, `The kept conversation, question ${i} ${m}`, {
        questionId: crypto.randomUUID(),
      });
  }
  return { context, page, m, long };
}

/**
 * A visit with the app's scripts already in the browser's cache (the person is signed in): when the screen was
 * there and what moved. The weight of the scripts is read from the build, not from here (see the document).
 */
async function visit(page: Page, url: string) {
  const cdp = await shaped(page);
  let api = 0;
  cdp.on("Network.responseReceived", (e) => {
    if (new URL(e.response.url).pathname.startsWith("/api/")) api++;
  });
  await page.addInitScript(() => {
    const w = window as unknown as {
      __lcp: number;
      __cls: number;
      __long: number;
      __moved: string[];
    };
    w.__moved = [];
    w.__lcp = 0;
    w.__cls = 0;
    w.__long = 0;
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__lcp = e.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as unknown as Array<{
        value: number;
        hadRecentInput: boolean;
        startTime: number;
        sources?: Array<{
          node: Element | null;
          previousRect: DOMRectReadOnly;
          currentRect: DOMRectReadOnly;
        }>;
      }>)
        if (!e.hadRecentInput) {
          w.__cls += e.value;
          // What moved, by its test id or tag: enough to find it, nothing of the page's words.
          for (const source of e.sources ?? []) {
            const el = source.node instanceof Element ? source.node : null;
            const named = el?.closest("[data-testid]")?.getAttribute("data-testid");
            w.__moved.push(
              `${e.value.toFixed(4)} at ${Math.round(e.startTime)} ms: ${el?.tagName ?? "?"} in ${named ?? "?"}, top ${Math.round(source.previousRect.y)} to ${Math.round(source.currentRect.y)}, height ${Math.round(source.previousRect.height)} to ${Math.round(source.currentRect.height)}`,
            );
          }
        }
    }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__long += Math.max(0, e.duration - 50);
    }).observe({ type: "longtask", buffered: true });
  });
  await page.goto(url, { waitUntil: "networkidle" });
  await expect(page.getByLabel("Your question")).toBeVisible();
  const seen = await page.evaluate(() => {
    const w = window as unknown as {
      __lcp: number;
      __cls: number;
      __long: number;
      __moved: string[];
    };
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return {
      lcp: w.__lcp,
      cls: w.__cls,
      blocked: w.__long,
      ttfb: nav.responseStart,
      moved: w.__moved,
    };
  });
  await cdp.detach();
  return { api, ...seen };
}

test("a visit to /sommelier, switch off and on", async ({ browser, request }) => {
  test.setTimeout(600_000);
  for (const [name, base] of [
    ["off", DEFAULT_URL],
    ["on", CONVERSATIONS_URL],
  ] as const) {
    const runs: Array<Awaited<ReturnType<typeof visit>>> = [];
    for (let i = 0; i < RUNS; i++) {
      const s = await seeded(browser, request, base, 12, 3);
      const fresh = await s.context.newPage();
      runs.push(await visit(fresh, `${base}/sommelier${name === "on" ? `?c=${s.long}` : ""}`));
      await s.context.close();
    }
    results[`visit-${name}`] = {
      note:
        name === "on"
          ? "12 conversations, the open one of 3 exchanges"
          : "the one kept conversation, 3 exchanges",
      apiRequestsFromThePage: spread(runs.map((r) => r.api)),
      ttfbMs: spread(runs.map((r) => r.ttfb)),
      lcpMs: spread(runs.map((r) => r.lcp)),
      cls: spread(runs.map((r) => r.cls * 1000)).median / 1000,
      blockedMs: spread(runs.map((r) => r.blocked)),
      moved: runs.at(-1)?.moved ?? [],
    };
  }
});

test("the history's actions: time, requests and model calls", async ({ browser, request }) => {
  test.setTimeout(600_000);
  const timings: Record<string, number[]> = {};
  const requests: Record<string, string[]> = {};
  let modelBefore = 0;
  let modelAfter = 0;
  for (let i = 0; i < RUNS; i++) {
    const s = await seeded(browser, request, CONVERSATIONS_URL, 40, 22);
    const { page } = s;
    modelBefore = (await modelCalls(s.m)).length;
    await page.goto("/sommelier");
    await expect(page.getByLabel("Your question")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await shaped(page);
    let calls: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith("/api/"))
        calls.push(`${r.method()} ${u.pathname.replace(/[0-9a-f-]{36}/, ":id")}`);
    });
    const timed = async (name: string, act: () => Promise<void>, done: () => Promise<void>) => {
      calls = [];
      const t0 = Date.now();
      await act();
      await done();
      (timings[name] ??= []).push(Date.now() - t0);
      await page.waitForLoadState("networkidle");
      requests[name] = [...calls];
    };
    const panel = page.getByTestId("sommelier-history").filter({ visible: true });
    const log = page.getByRole("log", { name: "Conversation with CELLR Sommelier" });

    await timed(
      "open the history (40 conversations, first 30 already with the page)",
      () => page.getByRole("button", { name: "Open conversations" }).click(),
      async () => void (await expect(panel.getByTestId("history-row").first()).toBeVisible()),
    );
    await timed(
      "next page of the history",
      () => panel.getByTestId("history-more").click(),
      async () => void (await expect(panel.getByTestId("history-row")).toHaveCount(40)),
    );
    await timed(
      "search (two words typed)",
      () => panel.getByRole("searchbox").fill("question 21"),
      async () =>
        void (await expect(
          panel.getByTestId("history-results").getByTestId("history-row").first(),
        ).toBeVisible()),
    );
    await panel.getByRole("searchbox").fill("");
    await timed(
      "open a conversation of 22 exchanges, not read before",
      () =>
        panel
          .getByTestId("history-row")
          .filter({ hasText: "Conversation 0" })
          .getByRole("button")
          .first()
          .click(),
      async () => void (await expect(log.getByText(/question 21/)).toBeVisible()),
    );
    await timed(
      "earlier messages (2 more exchanges)",
      () => page.getByTestId("older-messages").click(),
      async () => void (await expect(log.getByText(/question 0 /)).toBeVisible()),
    );
    await page.getByRole("button", { name: "Open conversations" }).click();
    await panel
      .getByTestId("history-row")
      .filter({ hasText: "Conversation 5" })
      .getByRole("button")
      .first()
      .click();
    await expect(log.getByText(/Conversation 5/).first()).toBeVisible();
    await page.getByRole("button", { name: "Open conversations" }).click();
    await timed(
      "open that conversation again (held on screen)",
      () =>
        panel
          .getByTestId("history-row")
          .filter({ hasText: "Conversation 0" })
          .getByRole("button")
          .first()
          .click(),
      async () => void (await expect(log.getByText(/question 21/)).toBeVisible()),
    );
    // How heavy the page is with 22 answers and their cards on it.
    const dom = await page.evaluate(() => document.querySelectorAll("*").length);
    (timings["elements in the page with 22 answers"] ??= []).push(dom);
    modelAfter = (await modelCalls(s.m)).length;
    await s.context.close();
  }
  results.actions = Object.fromEntries(
    Object.entries(timings).map(([name, ms]) => [
      name,
      { ...spread(ms), requests: requests[name] ?? [] },
    ]),
  );
  results.modelCallsDuringActions = modelAfter - modelBefore;
});

test("what a conversation weighs in the database", async ({ browser, request }) => {
  test.setTimeout(300_000);
  // One conversation of 10 exchanges, each answer with a card (the heavier kind: the counted facts ride along).
  const s = await seeded(browser, request, CONVERSATIONS_URL, 1, 10);
  const [conversation] = await sql<{ bytes: string }>(
    "select pg_column_size(c.*)::text as bytes from public.sommelier_conversations c where c.id = $1",
    [s.long],
  );
  const messages = await sql<{ role: string; rows: string; bytes: string; widest: string }>(
    `select m.role, count(*)::text as rows, round(avg(pg_column_size(m.*)))::text as bytes,
            max(pg_column_size(m.*))::text as widest
       from public.sommelier_messages m where m.conversation_id = $1 group by m.role order by m.role`,
    [s.long],
  );
  results.storage = {
    note: "pg_column_size of the rows as stored (compressed where Postgres compresses); indexes and row headers not included",
    conversationRowBytes: Number(conversation?.bytes ?? 0),
    messages: messages.map((m) => ({
      role: m.role,
      rows: Number(m.rows),
      averageBytes: Number(m.bytes),
      widestBytes: Number(m.widest),
    })),
  };
  await s.context.close();
});
