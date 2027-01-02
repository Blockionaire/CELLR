/** /admin: where the owner sees and manages the waitlist. One password (worker/gate.ts), no accounts. */
import { QUESTIONS } from "../src/survey";
import { view } from "./admin-page";
import { knock } from "./gate";
import { send } from "./mail";
import * as list from "./waitlist";

const PRIVATE = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: PRIVATE });

/** What the page shows of a signup. Never the link and the key: those belong to the person. */
const shown = (s: list.Signup) => ({
  id: s.id,
  email: s.email,
  founder: s.founder,
  created: s.created_at,
  mailed: s.mailed_at,
  confirmed: s.confirmed_at,
  answers: list.answers(s),
});

/** One cell of a spreadsheet file. An address that starts like a formula must not become one. */
const cell = (value: string | number | null) => {
  const text = String(value ?? "");
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};
const day = (at: number | null) => (at === null ? "" : new Date(at).toISOString().slice(0, 16));

function spreadsheet(rows: list.Signup[]): string {
  const label = (id: string, given: string | null) =>
    QUESTIONS.find((q) => q.id === id)?.options.find(([o]) => o === given)?.[1] ?? "";
  return [
    [
      "Email",
      "Founder number",
      "Signed up (UTC)",
      "Confirmed (UTC)",
      ...QUESTIONS.map((q) => q.ask),
    ],
    ...rows.map((s) => [
      s.email,
      s.founder,
      day(s.created_at),
      day(s.confirmed_at),
      ...QUESTIONS.map((q) => label(q.id, s[q.id])),
    ]),
  ]
    .map((line) => line.map(cell).join(","))
    .join("\r\n");
}

async function answer(request: Request, env: Env, url: URL): Promise<Response> {
  const route = `${request.method} ${url.pathname}`;
  if (route === "GET /admin") {
    const nonce = crypto.randomUUID();
    return new Response(view(nonce, env.STAGE === "preview"), {
      headers: {
        ...PRIVATE,
        "content-type": "text/html; charset=utf-8",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      },
    });
  }
  if (route === "GET /admin/signups") {
    return json({ spots: list.SPOTS, signups: (await list.everyone(env.DB)).map(shown) });
  }
  if (route === "GET /admin/signups.csv") {
    return new Response(`\uFEFF${spreadsheet(await list.everyone(env.DB))}`, {
      headers: {
        ...PRIVATE,
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="cellr-waitlist.csv"`,
      },
    });
  }
  // A change only comes from our own page: another site cannot send this content type, and has no cookie (SameSite=Strict).
  if (
    request.method !== "POST" ||
    !request.headers.get("content-type")?.startsWith("application/json")
  ) {
    return json({ error: "not-found" }, 404);
  }
  const { id } = await request.json<{ id?: unknown }>();
  if (!Number.isSafeInteger(id)) return json({ error: "bad-request" }, 400);
  const signup = await list.byId(env.DB, id as number);
  if (!signup) return json({ error: "gone" }, 404);

  if (route === "POST /admin/remove") {
    await list.remove(env.DB, signup.id);
    return json({ ok: true });
  }
  if (route === "POST /admin/mail") {
    if (signup.confirmed_at !== null) return json({ error: "confirmed" }, 409);
    const now = Date.now();
    if (!list.mayMail(signup, now)) return json({ error: "just-sent" }, 409);
    if (!(await send(env, signup, env.SITE_URL || url.origin))) return json({ error: "mail" }, 502);
    await list.mailed(env.DB, signup.id, now);
    return json({ ok: true });
  }
  return json({ error: "not-found" }, 404);
}

export async function admin(request: Request, env: Env, url: URL): Promise<Response> {
  const closed = await knock(request, env, {
    password: env.ADMIN_PASSWORD,
    cookie: "__Host-cellr-admin",
    login: "/admin/login",
    title: "Waitlist",
    text: "Only for the owner of CELLR.",
    sameSite: "Strict",
  });
  if (closed) return closed;
  try {
    return await answer(request, env, url);
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "admin error",
        path: url.pathname,
        error: error instanceof Error ? error.message : "unknown",
      }),
    );
    return json({ error: "server" }, 500);
  }
}
