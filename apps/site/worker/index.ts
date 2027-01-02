import { admin } from "./admin";
import { gate } from "./gate";
import { send } from "./mail";
import * as list from "./waitlist";

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isPreview = (env: Env) => env.STAGE === "preview";
/** The password page is there unless the configuration says "open", word for word. A preview is never open. */
const isOpen = (env: Env) => (env.DOOR as string) === "open" && !isPreview(env);

/** What the browser may know about its own signup. */
const mine = (s: list.Signup) => ({
  founder: s.founder,
  confirmed: s.confirmed_at !== null,
  answers: list.answers(s),
});

/** A small JSON body from our own page, or null. Another site cannot send this content type without asking first. */
async function body(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) return null;
  if (Number(request.headers.get("content-length") ?? 0) > 2000) return null;
  try {
    const value: unknown = await request.json();
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

async function overview(env: Env, me?: list.Signup) {
  return {
    total: list.SPOTS,
    taken: await list.takenSpots(env.DB),
    ...(me ? { me: mine(me) } : {}),
  };
}

async function join(request: Request, env: Env, site: string): Promise<Response> {
  const input = await body(request);
  if (!input) return json({ error: "bad-request" }, 400);
  // A field people never see. Whoever fills it in is a script: it hears that all is well, and nothing happens.
  if (input.website) return json({ ...(await overview(env)), known: true, mailed: true });
  const email = list.cleanEmail(input.email);
  if (!email) return json({ error: "email" }, 400);

  const now = Date.now();
  const { signup, known } = await list.add(env.DB, email, now);
  let sent = !list.mayMail(signup, now);
  if (!sent && (await send(env, signup, site))) {
    await list.mailed(env.DB, signup.id, now);
    sent = true;
  }
  // The number and the key belong to whoever owns the address. Someone who fills in an address that is on the list
  // already gets neither: only the e-mail leads to it.
  const own = known ? {} : { me: mine(signup), key: signup.key };
  const link = isPreview(env) && !sent ? { previewLink: `/#confirm=${signup.link}` } : {};
  return json({ ...(await overview(env)), known, mailed: sent, ...own, ...link });
}

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  const route = `${request.method} ${url.pathname}`;
  const site = env.SITE_URL || url.origin;

  if (route === "GET /api/waitlist") {
    const key = request.headers.get("x-cellr-key");
    const me = key ? await list.byKey(env.DB, key) : null;
    return json(await overview(env, me ?? undefined));
  }
  const linkInAddress = url.searchParams.get("link");
  if (route === "GET /api/waitlist/leave" && linkInAddress) {
    // A mail program that opens the unsubscribe address instead of posting to it: the page asks first.
    return Response.redirect(`${site}/#leave=${encodeURIComponent(linkInAddress)}`, 303);
  }
  if (request.method !== "POST") return json({ error: "not-found" }, 404);

  const visitor = request.headers.get("cf-connecting-ip") ?? "unknown";
  // The answers to the questions count apart: five quick taps must not use up the tries for signing up.
  const kind = url.pathname === "/api/waitlist/answer" ? "answer " : "";
  const { success } = await env.LIMIT.limit({ key: kind + visitor });
  if (!success) return json({ error: "slow-down" }, 429);

  // The mail program's own unsubscribe button (RFC 8058): a form, not JSON, and nobody to look at the answer.
  if (route === "POST /api/waitlist/leave" && linkInAddress) {
    await list.leave(env.DB, linkInAddress);
    return json({ left: true });
  }
  if (route === "POST /api/waitlist") return join(request, env, site);

  const input = await body(request);
  if (!input) return json({ error: "bad-request" }, 400);
  const { link, key } = input;

  if (route === "POST /api/waitlist/confirm" && typeof link === "string") {
    const signup = await list.confirm(env.DB, link, Date.now());
    if (!signup) return json({ error: "link" }, 404);
    return json({ ...(await overview(env, signup)), key: signup.key });
  }
  if (route === "POST /api/waitlist/leave" && typeof link === "string") {
    return (await list.leave(env.DB, link))
      ? json(await overview(env))
      : json({ error: "link" }, 404);
  }
  if (route === "POST /api/waitlist/answer" && typeof key === "string") {
    const kept = await list.answer(env.DB, key, input.question, input.answer);
    if (kept === null) return json({ error: "bad-request" }, 400);
    return kept ? json({ ok: true }) : json({ error: "key" }, 404);
  }
  return json({ error: "not-found" }, 404);
}

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
      return admin(request, env, url); // has a password of its own, whether the site is open or not
    }
    if (!isOpen(env)) {
      const closed = await gate(request, env);
      if (closed) return closed;
    }
    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(request, env, url);
      } catch (error) {
        console.error(
          JSON.stringify({
            message: "waitlist error",
            path: url.pathname,
            error: error instanceof Error ? error.message : "unknown",
          }),
        );
        return json({ error: "server" }, 500);
      }
    }
    const page = await env.ASSETS.fetch(request);
    if (isOpen(env)) return page;
    const answer = new Response(page.body, page);
    answer.headers.set("x-robots-tag", "noindex, nofollow");
    return answer;
  },

  // Every hour: e-mails that did not go out yet, founder numbers nobody confirmed, addresses to forget.
  async scheduled(_event, env): Promise<void> {
    const now = Date.now();
    let sent = 0;
    if (env.SITE_URL) {
      for (const signup of await list.stillToMail(env.DB, 20)) {
        if (!(await send(env, signup, env.SITE_URL))) break; // not set up, or over the day's limit: next hour
        await list.mailed(env.DB, signup.id, now);
        sent++;
      }
    }
    console.log(
      JSON.stringify({ message: "hourly round", sent, ...(await list.tidy(env.DB, now)) }),
    );
  },
} satisfies ExportedHandler<Env>;
