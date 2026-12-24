import { afterEach, describe, expect, it, vi } from "vitest";
import { ROBOT_CHECK_PAGE_PATH, SIGN_IN_CHECK_PATH, SIGN_IN_CHECK } from "@cellr/domain";
import { GET as check } from "./check/route";
import { GET as page } from "./robot-check/route";

const SITE = "1x00000000000000000000AA"; // Cloudflare's public test key
const params = { params: Promise.resolve({}) };
const ask = () => check(new Request(`https://cellr.test/api/v1${SIGN_IN_CHECK_PATH}`), params);
const open = (query = "") =>
  page(new Request(`https://cellr.test${ROBOT_CHECK_PAGE_PATH}${query}`), params);

describe("the robot check, seen from outside", () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([undefined, "", "yes"])(
    "without a site key (%j) there is none, and no page",
    async (key) => {
      vi.stubEnv("CELLR_TURNSTILE_SITE_KEY", key);
      const answer = await ask();
      expect(answer.status).toBe(200);
      expect(await answer.json()).toEqual({ check: null });
      const none = await open();
      expect(none.status).toBe(404);
      expect(await none.text()).not.toContain("cloudflare");
    },
  );

  it("with one, the app is told which check, never the key", async () => {
    vi.stubEnv("CELLR_TURNSTILE_SITE_KEY", SITE);
    const text = await (await ask()).text();
    expect(JSON.parse(text)).toEqual({ check: SIGN_IN_CHECK });
    expect(text).not.toContain(SITE);
  });

  it("the page is HTML, never stored, with a policy and a nonce of its own each time", async () => {
    vi.stubEnv("CELLR_TURNSTILE_SITE_KEY", SITE);
    const [a, b] = [await open("?lang=nl"), await open("?lang=nl")];
    expect(a.status).toBe(200);
    expect(a.headers.get("content-type")).toContain("text/html");
    expect(a.headers.get("cache-control")).toContain("no-store");
    expect(a.headers.get("set-cookie")).toBeNull();
    const nonce = (r: Response) =>
      /'nonce-([^']+)'/.exec(r.headers.get("content-security-policy") ?? "")?.[1];
    expect(nonce(a)).toBeTruthy();
    expect(nonce(a)).not.toBe(nonce(b));
    expect(await a.text()).toContain(`<script nonce="${nonce(a)}">`);
  });
});
