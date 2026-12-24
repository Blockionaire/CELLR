import {
  readSignInCheck,
  ROBOT_CHECK_PAGE_PATH,
  ROBOT_CHECK_SECONDS,
  RobotCheckMessageSchema,
  SIGN_IN_CHECK_PATH,
} from "@cellr/domain";
import { deadline, readJsonWithin, type Fetch } from "../api/client";
import { SignInError } from "./auth-errors";

/**
 * THE ROBOT CHECK BEFORE A CODE IS E-MAILED (docs/OPEN-SIGNUP.md; docs/mobile/NATIVE-AUTH-CONTRACT.md §3.1).
 *
 * Supabase Auth can demand a token of Cloudflare Turnstile with every request for a code. Turnstile only works in a web
 * page, so the app opens CELLR's own small page with nothing but that check in a web view (ui/robot-check-view.tsx),
 * for as long as it takes, and gets the token as a message. This file holds the rules, without React Native:
 *
 * - The server is asked first, before every code, whether there is a check (`GET /api/v1/auth/check`). No: nothing of
 *   Cloudflare is loaded, and no web view is made. That question, to our own server, is the one thing that is always new.
 * - A check this app does not know: it is too old, and says so (UPDATE_REQUIRED) instead of failing without a reason.
 * - No answer, no network, a check that fails or never comes: go on without a token. Supabase Auth decides, and its
 *   refusal (CHECK_FAILED) is put in words. So a fault here never locks anyone out while the check is off.
 * - One check, one token, one request: another code gets a check of its own, so no token is ever old or used twice.
 */

/** The person stopped the check: no code is asked for, and nothing went wrong. */
export class RobotCheckStopped extends Error {
  constructor() {
    super("The robot check was stopped.");
    this.name = "RobotCheckStopped";
  }
}

/** A check under way, for the screen. `asks`: Cloudflare wants the person to do something in it. */
export interface RobotCheckRun {
  id: number;
  asks: boolean;
}

export interface RobotCheck {
  /** The check under way, or null. */
  getSnapshot(): RobotCheckRun | null;
  subscribe(listener: () => void): () => void;
  /**
   * A fresh token for one request for a code; undefined when there is no check or it could not be done. Rejects with
   * UPDATE_REQUIRED (a SignInError), or RobotCheckStopped when stopped or when `signal` aborts.
   */
  token(signal?: AbortSignal): Promise<string | undefined>;
  /** A message from run `id`'s web view; `from` is the address of the page it shows. */
  hear(id: number, data: string, from: string): void;
  /** Run `id`'s page could not be shown. */
  failed(id: number): void;
  /** Ends what is under way, also while the server is still being asked: then no check starts and no code is asked for. */
  stop(): void;
}

/** How long the question whether there is a check may take: it stands between a tap and a code. */
const ASK_TIMEOUT_MS = 8_000;

/** The page with the check, in the app's language and appearance. */
export const robotCheckUrl = (
  baseUrl: string,
  look: { locale: "en" | "nl"; scheme: "light" | "dark" },
): string => `${baseUrl}${ROBOT_CHECK_PAGE_PATH}?lang=${look.locale}&theme=${look.scheme}`;

/** Where Turnstile's own box comes from. */
const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";

/**
 * What the web view may load: our own page as the page itself, exactly, and inside it Turnstile's box (with the empty
 * frames Cloudflare documents that it needs). Everything else, a tapped link included, is refused.
 */
export function mayLoad(request: { url: string; isTopFrame: boolean }, pageUrl: string): boolean {
  if (request.isTopFrame) return request.url === pageUrl;
  return (
    request.url === "about:blank" ||
    request.url === "about:srcdoc" ||
    request.url.startsWith(`${TURNSTILE_ORIGIN}/`)
  );
}

export function createRobotCheck(options: {
  /** The environment's origin, fixed at build time. */
  baseUrl: string;
  fetch?: Fetch;
  askTimeoutMs?: number;
}): RobotCheck {
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));
  const listeners = new Set<() => void>();
  let count = 0;
  let snapshot: RobotCheckRun | null = null;
  /** The question to the server that is still open: `stop`, or a newer check, aborts it. */
  let asking: AbortController | null = null;
  let running: {
    id: number;
    passed(token?: string): void;
    stopped(): void;
    asks(): void;
  } | null = null;

  const show = (next: RobotCheckRun | null) => {
    snapshot = next;
    for (const listener of [...listeners]) listener();
  };

  /** Whether there is a check, as `readSignInCheck` says it; null when the server did not say. */
  const ask = async (outer?: AbortSignal) => {
    const { signal, done } = deadline(options.askTimeoutMs ?? ASK_TIMEOUT_MS, outer);
    try {
      const response = await doFetch(`${options.baseUrl}/api/v1${SIGN_IN_CHECK_PATH}`, {
        method: "GET",
        headers: { accept: "application/json" },
        credentials: "omit",
        signal,
      });
      return response.ok ? readSignInCheck(await readJsonWithin(response, signal)) : null;
    } catch {
      return null;
    } finally {
      done();
    }
  };

  const run = (signal?: AbortSignal) =>
    new Promise<string | undefined>((resolve, reject) => {
      const id = ++count;
      const late = setTimeout(() => finish(() => resolve(undefined)), ROBOT_CHECK_SECONDS * 1000);
      const stopped = () => finish(() => reject(new RobotCheckStopped()));
      const finish = (settle: () => void) => {
        if (running?.id !== id) return;
        running = null;
        clearTimeout(late);
        signal?.removeEventListener("abort", stopped);
        settle();
        show(null);
      };
      running = {
        id,
        passed: (token) => finish(() => resolve(token)),
        stopped,
        asks: () => {
          clearTimeout(late); // a person may take their time
          show({ id, asks: true });
        },
      };
      signal?.addEventListener("abort", stopped);
      show({ id, asks: false });
    });

  const stop = () => {
    asking?.abort();
    asking = null;
    running?.stopped();
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async token(signal) {
      stop();
      const mine = new AbortController();
      asking = mine;
      const left = () => mine.abort();
      if (signal?.aborted) left();
      signal?.addEventListener("abort", left);
      const check = await ask(mine.signal);
      signal?.removeEventListener("abort", left);
      if (mine.signal.aborted) throw new RobotCheckStopped();
      asking = null;
      if (check === "unknown") throw new SignInError("UPDATE_REQUIRED");
      if (check !== "known") return undefined;
      return run(signal);
    },
    hear(id, data, from) {
      if (running?.id !== id || !from.startsWith(`${options.baseUrl}${ROBOT_CHECK_PAGE_PATH}`))
        return;
      let body: unknown = null;
      try {
        body = JSON.parse(data);
      } catch {
        return;
      }
      const message = RobotCheckMessageSchema.safeParse(body);
      if (!message.success) return;
      if (message.data.type === "token") running.passed(message.data.token);
      else if (message.data.type === "failed") running.passed();
      else if (message.data.type === "asks") running.asks();
    },
    failed(id) {
      if (running?.id === id) running.passed();
    },
    stop,
  };
}
