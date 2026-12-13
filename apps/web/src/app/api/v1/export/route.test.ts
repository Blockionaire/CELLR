import { describe, expect, it, vi } from "vitest";
import { createRateLimiter } from "@/server/ratelimit/service";

vi.mock("@/server/context", () => ({
  requireContext: vi.fn(async () => ({ userId: "me", email: "a@b.co", db: {}, via: "cookie" })),
}));

// A sliding window like consume_rate_limit's: per bucket, the starts within the window; the check and the count are
// one step (the database does them under an advisory lock), the answer comes a moment later.
const starts = new Map<string, number[]>();
const limiter = createRateLimiter({
  async consume(bucket, limit, windowSeconds) {
    const now = Date.now();
    const recent = (starts.get(bucket) ?? []).filter((t) => t > now - windowSeconds * 1000);
    const allowed = recent.length < limit;
    if (allowed) recent.push(now);
    starts.set(bucket, recent);
    await new Promise((resolve) => setTimeout(resolve, 5));
    return allowed;
  },
});

const LINES = 60_000;
const line = (k: number) => ({
  rackId: "r1",
  type: "bottle_moved",
  occurredAt: new Date(Date.UTC(2026, 0, 1) + k * 1000).toISOString(),
  asActor: true,
  asOwner: true,
  asSubject: false,
  wine: null,
  from: null,
  to: { shelf: 1, position: 1, index: 1 },
});
const v1 = { app: "cellr", version: 1, exportedAt: "2026-12-07T10:00:00.000Z", bottles: [] };
let streams = true;
let pagesRead = 0;
const exportService = {
  get streamsHistory() {
    return streams;
  },
  everything: vi.fn(async () => v1),
  everythingV2: vi.fn(async () => ({
    data: {
      app: "cellr",
      version: 2,
      exportedAt: "2026-12-07T10:00:00.000Z",
      ...(streams
        ? {
            sharedRacks: {
              memberships: [],
              bottles: [],
              requests: [],
              invitations: [],
              history: [],
            },
          }
        : {}),
    },
    history: streams
      ? async function* () {
          for (let p = 0; p < LINES / 1000; p += 1) {
            pagesRead += 1;
            yield Array.from({ length: 1000 }, (_, k) => line(p * 1000 + k));
          }
        }
      : null,
  })),
};
vi.mock("@/server/services", () => ({
  servicesFor: () => ({ limiter, export: exportService }),
}));

const { GET } = await import("./route");
const get = (query = "") =>
  GET(new Request(`https://cellr.test/api/v1/export${query}`), { params: Promise.resolve({}) });

describe("GET /api/v1/export", () => {
  it("version 1 is written as it always was, and is not held to the streamed export's limits", async () => {
    starts.clear();
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(JSON.stringify(v1, null, 2));
    expect([...starts.keys()]).toEqual(["export"]);
  });

  it("version 2 with a shared-rack history of 60,000 lines streams all of it as valid JSON", async () => {
    starts.clear();
    streams = true;
    pagesRead = 0;
    const res = await get("?version=2");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    // the body is a stream: no page has been read before the download is
    expect(pagesRead).toBe(0);
    const body = JSON.parse(await res.text()) as { sharedRacks: { history: unknown[] } };
    expect(body.sharedRacks.history).toHaveLength(LINES);
    expect(body.sharedRacks.history[LINES - 1]).toEqual(line(LINES - 1));
    expect(pagesRead).toBe(LINES / 1000);
  });

  it("ONE AT A TIME: a second export started while the first runs is refused before anything is read", async () => {
    starts.clear();
    streams = true;
    exportService.everythingV2.mockClear();
    const [a, b] = await Promise.all([get("?version=2"), get("?version=2")]);
    expect([a.status, b.status].sort()).toEqual([200, 429]);
    expect(exportService.everythingV2).toHaveBeenCalledTimes(1);
    // ...and a few an hour: past the 70 s, the fifth start in the hour is refused too
    starts.set("export_stream_hour", [Date.now(), Date.now(), Date.now(), Date.now()]);
    starts.delete("export_stream");
    expect((await get("?version=2")).status).toBe(429);
  });

  it("version 2 without a shared-rack history is not held to the streamed export's limits", async () => {
    starts.clear();
    streams = false;
    const [a, b] = await Promise.all([get("?version=2"), get("?version=2")]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect(JSON.parse(await a.text())).not.toHaveProperty("sharedRacks");
    expect([...starts.keys()]).toEqual(["export"]);
  });
});
