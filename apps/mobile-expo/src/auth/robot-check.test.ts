import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ROBOT_CHECK_SECONDS, SIGN_IN_CHECK } from "@cellr/domain";
import type { Fetch } from "../api/client";
import { signInMessage } from "../ui/copy";
import { createRobotCheck, mayLoad, RobotCheckStopped, robotCheckUrl } from "./robot-check";

const BASE = "https://cellr.test";
const PAGE = robotCheckUrl(BASE, { locale: "nl", scheme: "dark" });
const json = (body: unknown, status = 200) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status });

function setup(answer: () => Promise<Response> = async () => json({ check: SIGN_IN_CHECK })) {
  const fetch = vi.fn<Fetch>(answer);
  const check = createRobotCheck({ baseUrl: BASE, fetch });
  const say = (message: unknown, from = PAGE) =>
    check.hear(check.getSnapshot()?.id ?? 0, JSON.stringify(message), from);
  /** Until the web view would be on the screen. */
  const shown = () => vi.waitFor(() => expect(check.getSnapshot()).not.toBeNull());
  return { check, fetch, say, shown };
}

describe("whether there is a robot check", () => {
  it("no: no web view, no token, and the question carries nothing about anyone", async () => {
    const { check, fetch } = setup(async () => json({ check: null }));
    const seen = vi.fn();
    check.subscribe(seen);
    await expect(check.token()).resolves.toBeUndefined();
    expect(seen).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`${BASE}/api/v1/auth/check`);
    expect(init).toMatchObject({ method: "GET", credentials: "omit" });
    expect(init.headers).toEqual({ accept: "application/json" });
  });

  it("one this app does not know: it says to update, and shows nothing", async () => {
    for (const other of [{ kind: "turnstile", version: 2 }, { kind: "new" }]) {
      const { check } = setup(async () => json({ check: other }));
      const failure = await check.token().catch((e: unknown) => e);
      expect(signInMessage(failure)).toBe("mobile.security.signIn.updateRequired");
      expect(check.getSnapshot()).toBeNull();
    }
  });

  it.each([
    ["no network", async () => Promise.reject(new Error("offline"))],
    ["an older server", async () => json({ error: { code: "NOT_FOUND" } }, 404)],
    ["a server error", async () => json("oops", 500)],
    ["somebody else's page", async () => json("<html>")],
  ])("%s: on without a token, Supabase Auth decides", async (_what, answer) => {
    const { check } = setup(answer);
    await expect(check.token()).resolves.toBeUndefined();
  });

  it("a server that does not answer is not waited for without end", async () => {
    const check = createRobotCheck({
      baseUrl: BASE,
      askTimeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_, reject) =>
          init.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
        ),
    });
    await expect(check.token()).resolves.toBeUndefined();
  });
});

describe("a robot check under way", () => {
  it("gives the token, and is gone from the screen", async () => {
    const { check, say, shown } = setup();
    const token = check.token();
    await shown();
    expect(check.getSnapshot()).toMatchObject({ asks: false });
    say({ type: "ready" });
    say({ type: "token", token: "token-1" });
    await expect(token).resolves.toBe("token-1");
    expect(check.getSnapshot()).toBeNull();
  });

  it("every code gets a check of its own", async () => {
    const { check, fetch, say, shown } = setup();
    const ids: number[] = [];
    for (const n of [1, 2]) {
      const token = check.token();
      await shown();
      ids.push(check.getSnapshot()!.id);
      say({ type: "token", token: `token-${n}` });
      await expect(token).resolves.toBe(`token-${n}`);
    }
    expect(ids[0]).not.toBe(ids[1]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("a check that fails, or a page that cannot be shown: on without a token", async () => {
    for (const how of ["said", "error"]) {
      const { check, say, shown } = setup();
      const token = check.token();
      await shown();
      if (how === "said") say({ type: "failed" });
      else check.failed(check.getSnapshot()!.id);
      await expect(token).resolves.toBeUndefined();
    }
  });

  it("listens only to its own page, and only to what that page can say", async () => {
    const { check, say, shown } = setup();
    const token = check.token();
    await shown();
    const { id } = check.getSnapshot()!;
    say({ type: "token", token: "forged" }, "https://evil.test/api/v1/auth/robot-check");
    say({ type: "token", token: "forged" }, `${BASE}/elsewhere`);
    check.hear(id - 1, JSON.stringify({ type: "token", token: "of an earlier check" }), PAGE);
    check.hear(id, "not json", PAGE);
    say({ type: "token", token: "x".repeat(2049) });
    say({ type: "token", token: "real" });
    await expect(token).resolves.toBe("real");
  });

  it("stopped by the person, or its screen gone: no code, and nothing to say", async () => {
    const { check, shown } = setup();
    const stopped = check.token();
    await shown();
    check.stop();
    await expect(stopped).rejects.toBeInstanceOf(RobotCheckStopped);

    const leaving = new AbortController();
    const left = check.token(leaving.signal);
    await shown();
    leaving.abort();
    await expect(left).rejects.toBeInstanceOf(RobotCheckStopped);
    expect(check.getSnapshot()).toBeNull();
  });

  it("left while the server is still being asked: no check starts, and no code is asked for", async () => {
    // a server that answers only when told to; it hears an abort as fetch does
    const slow = () => {
      let answer = () => {};
      const signals: AbortSignal[] = [];
      const check = createRobotCheck({
        baseUrl: BASE,
        fetch: (_url, init) => {
          signals.push(init.signal!);
          return new Promise((resolve, reject) => {
            answer = () => resolve(json({ check: SIGN_IN_CHECK }));
            init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
          });
        },
      });
      return { check, signals, answer: () => answer() };
    };

    const screen = slow();
    const left = screen.check.token();
    screen.check.stop();
    await expect(left).rejects.toBeInstanceOf(RobotCheckStopped);
    expect(screen.signals[0]!.aborted).toBe(true);
    expect(screen.check.getSnapshot()).toBeNull();

    // the answer was already on its way in
    const late = slow();
    const justLeft = late.check.token();
    late.answer();
    late.check.stop();
    await expect(justLeft).rejects.toBeInstanceOf(RobotCheckStopped);
    expect(late.check.getSnapshot()).toBeNull();

    // a newer one takes the place of the older, and is itself not stopped
    const twice = slow();
    const older = twice.check.token();
    const newer = twice.check.token();
    await expect(older).rejects.toBeInstanceOf(RobotCheckStopped);
    twice.answer();
    await vi.waitFor(() => expect(twice.check.getSnapshot()).not.toBeNull());
    twice.check.failed(twice.check.getSnapshot()!.id);
    await expect(newer).resolves.toBeUndefined();
  });

  describe("and time", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    it("a check that never comes is given up", async () => {
      const { check } = setup();
      const done = vi.fn();
      void check.token().then(done);
      await vi.advanceTimersByTimeAsync(ROBOT_CHECK_SECONDS * 1000 - 50);
      expect(done).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
      expect(done).toHaveBeenCalledWith(undefined);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("a person who is asked something may take their time", async () => {
      const { check, say } = setup();
      const done = vi.fn();
      void check.token().then(done);
      await vi.advanceTimersByTimeAsync(10);
      say({ type: "asks" });
      expect(check.getSnapshot()).toMatchObject({ asks: true });
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(done).not.toHaveBeenCalled();
      say({ type: "token", token: "late" });
      await vi.advanceTimersByTimeAsync(0);
      expect(done).toHaveBeenCalledWith("late");
    });
  });
});

describe("what the web view may load", () => {
  it.each([
    [PAGE, true, true],
    [`${BASE}/`, true, false],
    [`${BASE}/sign-in`, true, false],
    [`${PAGE}&more=1`, true, false],
    ["https://challenges.cloudflare.com/turnstile/", true, false], // never as the page itself
    ["https://www.cloudflare.com/privacypolicy/", true, false],
    ["about:blank", true, false],
    ["https://challenges.cloudflare.com/cdn-cgi/challenge", false, true],
    ["about:blank", false, true],
    ["about:srcdoc", false, true],
    [PAGE, false, false],
    ["https://challenges.cloudflare.com.evil.test/", false, false],
    ["http://challenges.cloudflare.com/", false, false],
    ["https://evil.test/", false, false],
    ["cellr://open", false, false],
    ["tel:112", true, false],
  ])("%s (as the page itself: %s): %s", (url, isTopFrame, allowed) => {
    expect(mayLoad({ url, isTopFrame }, PAGE)).toBe(allowed);
  });
});
