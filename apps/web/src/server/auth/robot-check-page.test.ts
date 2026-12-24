import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ROBOT_CHECK_PAGE_PATH, RobotCheckMessageSchema } from "@cellr/domain";
import { buildCsp } from "@/lib/csp";
import nextConfig from "../../../next.config";
import {
  ROBOT_CHECK_SCRIPT,
  robotCheckCsp,
  robotCheckHtml,
  robotCheckLook,
  TURNSTILE_ORIGIN,
} from "./robot-check-page";

const SITE = "1x00000000000000000000AA"; // Cloudflare's public test key

type Options = Record<string, unknown> & {
  callback(token: string): void;
  "error-callback"(code?: string): boolean;
  "before-interactive-callback"(): void;
  "unsupported-callback"(): void;
};

/** Runs the page's script in a stand-in for a browser window, up to where Cloudflare's script would be there. */
function page({ app = false, width = 390 } = {}) {
  const said: unknown[] = [];
  const parent = {
    postMessage: vi.fn((data: { cellrRobotCheck: unknown }, target: string) => {
      expect(target).toBe("https://cellr.test"); // never "*"
      said.push(data.cellrRobotCheck);
    }),
  };
  const render = vi.fn<(box: string, options: Options) => string | undefined>(() => "widget");
  const window: Record<string, unknown> = {
    innerWidth: width,
    location: { origin: "https://cellr.test" },
    parent,
    turnstile: { render },
  };
  if (app)
    window.ReactNativeWebView = { postMessage: (text: string) => said.push(JSON.parse(text)) };
  const script: Record<string, unknown> = {};
  const document = {
    createElement: () => script,
    head: { appendChild: vi.fn() },
  };
  const config = {
    sitekey: SITE,
    lang: "nl",
    theme: "dark",
    nonce: "n",
    src: "https://x.test/a.js",
  };
  new Function("window", "document", "config", `${ROBOT_CHECK_SCRIPT}(config)`)(
    window,
    document,
    config,
  );
  return {
    said,
    script,
    render,
    start: () => {
      (window.cellrRobotCheck as () => void)();
      return render.mock.calls[0]![1];
    },
  };
}

describe("the script of the page with the robot check", () => {
  it("says it is there, and loads Cloudflare's script with the page's nonce", () => {
    const p = page();
    expect(p.said).toEqual([{ type: "ready" }]);
    expect(p.script).toMatchObject({ src: "https://x.test/a.js", nonce: "n" });
  });

  it("shows nothing unless Cloudflare asks something, in the person's language and theme", () => {
    const p = page();
    expect(p.start()).toMatchObject({
      sitekey: SITE,
      language: "nl",
      theme: "dark",
      appearance: "interaction-only",
      size: "flexible",
    });
    expect(page({ width: 280 }).start().size).toBe("compact");
  });

  it.each([false, true])("passes the token on, once (in the app: %s)", (app) => {
    const p = page({ app });
    const widget = p.start();
    widget["before-interactive-callback"]();
    widget.callback("token-1");
    widget.callback("token-2"); // Turnstile renews by itself; nobody waits for that one
    widget["error-callback"]("300030");
    expect(p.said).toEqual([
      { type: "ready" },
      { type: "asks" },
      { type: "token", token: "token-1" },
    ]);
    for (const message of p.said)
      expect(RobotCheckMessageSchema.safeParse(message).success).toBe(true);
  });

  it("Cloudflare's script cannot be loaded: failed, at once", () => {
    const p = page();
    (p.script.onerror as () => void)();
    expect(p.said.at(-1)).toEqual({ type: "failed" });
  });

  it("one failure is tried again by Turnstile itself, a second one ends it", () => {
    const p = page();
    const widget = p.start();
    expect(widget["error-callback"]("300030")).toBe(true); // handled here: nothing in the console
    expect(p.said).toEqual([{ type: "ready" }]);
    widget["error-callback"]("300030");
    expect(p.said.at(-1)).toEqual({ type: "failed" });
  });

  it.each(["110100", "110200", "200100", "400020"])(
    "a failure that trying again cannot cure ends it at once: %s",
    (code) => {
      const p = page();
      p.start()["error-callback"](code);
      expect(p.said.at(-1)).toEqual({ type: "failed" });
    },
  );

  it("a person who is asked something gets more tries", () => {
    const p = page();
    const widget = p.start();
    widget["before-interactive-callback"]();
    for (let i = 0; i < 4; i++) widget["error-callback"]("110620"); // not answered in time
    expect(p.said.at(-1)).toEqual({ type: "asks" });
    widget["error-callback"]("110620");
    expect(p.said.at(-1)).toEqual({ type: "failed" });
  });

  it("a browser Turnstile does not support, or a box it does not draw: failed", () => {
    const old = page();
    old.start()["unsupported-callback"]();
    expect(old.said.at(-1)).toEqual({ type: "failed" });
    const none = page();
    none.render.mockReturnValueOnce(undefined);
    none.start();
    expect(none.said.at(-1)).toEqual({ type: "failed" });
    const broken = page();
    broken.render.mockImplementationOnce(() => {
      throw new Error("no");
    });
    broken.start();
    expect(broken.said.at(-1)).toEqual({ type: "failed" });
  });
});

describe("the page with the robot check", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("takes only the fixed words for its language and theme from the address", () => {
    const look = (query: string) => robotCheckLook(new URLSearchParams(query));
    expect(look("lang=nl&theme=dark")).toEqual({ lang: "nl", theme: "dark" });
    expect(look("")).toEqual({ lang: "en", theme: "auto" });
    expect(look(`lang="><script>&theme=</script>`)).toEqual({ lang: "en", theme: "auto" });
  });

  it("is in the language asked for, with a title, and no other address than Cloudflare's", () => {
    const html = robotCheckHtml(SITE, { lang: "nl", theme: "light" }, "abc");
    expect(html).toContain('<html lang="nl">');
    expect(html).toContain("<title>Robotcontrole</title>");
    expect(html).toContain(SITE);
    expect(new Set(html.match(/https?:\/\/[a-z.]+/g))).toEqual(new Set([TURNSTILE_ORIGIN]));
    expect(html.match(/<(script|style)(?! nonce="abc")/g)).toBeNull();
  });

  it("its policy opens exactly what Cloudflare documents, for this page alone", () => {
    const csp = robotCheckCsp("abc");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'nonce-abc' 'strict-dynamic';");
    expect(csp).toContain("frame-src https://challenges.cloudflare.com;");
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp.match(/https?:/g)).toHaveLength(1);
    // the policy of every other page names Cloudflare nowhere, whether there is a check or not
    vi.stubEnv("CELLR_TURNSTILE_SITE_KEY", SITE);
    expect(
      buildCsp({ nonce: "n", isDev: false, supabaseUrl: "https://ref.supabase.co" }),
    ).not.toMatch(/cloudflare|frame-src/);
  });

  it("only this page may be shown in a frame, and only by CELLR itself", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost:54321");
    const rules = await nextConfig(PHASE_PRODUCTION_BUILD).headers!();
    const frames = rules.flatMap(({ source, headers }) =>
      headers.filter((h) => h.key === "X-Frame-Options").map((h) => [source, h.value]),
    );
    // the last rule that matches a path wins
    expect(frames).toEqual([
      ["/:path*", "DENY"],
      [ROBOT_CHECK_PAGE_PATH, "SAMEORIGIN"],
    ]);
  });
});
