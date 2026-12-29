import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { VintageInsightView } from "@cellr/domain";
import { insightPendingKey, serverWritingKey } from "@/features/insights/hooks";
import { profileInBackground, type ProfileCalls } from "./hooks";

/**
 * The profile and value a single add asks for by itself (useAddBottles), against a programmed server. What matters
 * is which paid calls go out: a value is only looked up for a wine that has its profile, and nothing at all is asked
 * when the server writes the profile itself (CELLR_AUTO_PROFILE).
 */
const view = (over: Record<string, unknown> = {}) =>
  ({
    ready: true,
    insight: null,
    valuationsReady: true,
    valuation: null,
    nextValuationAt: null,
    ...over,
  }) as unknown as VintageInsightView;

function server(answers: { read?: VintageInsightView; profile?: VintageInsightView | Error }) {
  const sent: string[] = [];
  const calls: ProfileCalls = {
    get: async <T>(path: string) => {
      sent.push(`GET ${path}`);
      return (answers.read ?? view()) as T;
    },
    post: async <T>(path: string) => {
      sent.push(`POST ${path}`);
      if (path.endsWith("/insight")) {
        const out = answers.profile ?? view({ insight: { id: "written" } });
        if (out instanceof Error) throw out;
        return out as T;
      }
      return view({ insight: { id: "written" }, valuation: { id: "v" } }) as T;
    },
  };
  return { calls, sent };
}

const run = (calls: ProfileCalls, serverWrites: boolean) =>
  profileInBackground(new QueryClient(), "v-1", () => {}, serverWrites, calls);

describe("the profile a single add asks for by itself", () => {
  it("without the switch: the profile, then the value", async () => {
    const s = server({});
    await run(s.calls, false);
    expect(s.sent).toEqual([
      "GET /cellar/v-1/insight",
      "POST /cellar/v-1/insight",
      "POST /cellar/v-1/value",
    ]);
  });

  it("when the server writes the profile: nothing is asked, not the profile and not the value", async () => {
    const s = server({});
    await run(s.calls, true);
    expect(s.sent).toEqual(["GET /cellar/v-1/insight"]);
  });

  it("when the server really started the profile: the cards are told it is being written, not that it did not run", async () => {
    const s = server({});
    const queryClient = new QueryClient();
    const before = Date.now();
    await profileInBackground(queryClient, "v-1", () => {}, "writing", s.calls);
    expect(s.sent).toEqual(["GET /cellar/v-1/insight"]);
    expect(queryClient.getQueryData(insightPendingKey("v-1"))).toBe(false);
    const since = queryClient.getQueryData<number>(serverWritingKey("v-1"));
    expect(since).toBeGreaterThanOrEqual(before);
    expect(since).toBeLessThanOrEqual(Date.now());
    // the server decides but started nothing (not first, a replay, past the ceiling), or no switch: nothing says so,
    // and nothing is paid unasked when the server decides
    for (const serverWrites of [true, false]) {
      const other = new QueryClient();
      const calls = server({});
      await profileInBackground(other, "v-1", () => {}, serverWrites, calls.calls);
      expect(other.getQueryData(serverWritingKey("v-1"))).toBeUndefined();
      if (serverWrites) expect(calls.sent).toEqual(["GET /cellar/v-1/insight"]);
    }
  });

  it("a refused profile is no reason to pay for a value", async () => {
    const refused = server({ profile: new Error("refused") });
    await run(refused.calls, false);
    expect(refused.sent).toEqual(["GET /cellar/v-1/insight", "POST /cellar/v-1/insight"]);
    // an answer without a profile neither
    const empty = server({ profile: view() });
    await run(empty.calls, false);
    expect(empty.sent).toEqual(["GET /cellar/v-1/insight", "POST /cellar/v-1/insight"]);
  });

  it("a wine that has its profile already gets its value, also when the server writes profiles", async () => {
    for (const serverWrites of [false, true]) {
      const s = server({ read: view({ insight: { id: "kept" } }) });
      await run(s.calls, serverWrites);
      expect(s.sent).toEqual(["GET /cellar/v-1/insight", "POST /cellar/v-1/value"]);
    }
  });
});
