import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getPlatformProxy } from "wrangler";
import worker from "../worker/index";
import * as list from "../worker/waitlist";

const HOUR = 3_600_000;
const SITE = "https://site.example";
let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let db: D1Database;
let env: Env;
let allowed = true;
const mails: { to: string[]; subject: string; text: string; headers: Record<string, string> }[] =
  [];
let resend = 200;

beforeAll(async () => {
  // The real D1 engine on this computer, empty and in memory. Nothing here reaches Cloudflare.
  proxy = await getPlatformProxy<Env>({ persist: false, remoteBindings: false });
  db = proxy.env.DB;
  const sql = readFileSync(new URL("../migrations/0001_waitlist.sql", import.meta.url), "utf8");
  for (const statement of sql.replace(/--.*$/gm, "").split(";"))
    if (statement.trim()) await db.prepare(statement).run();
});
afterAll(() => proxy.dispose());

beforeEach(async () => {
  await db.prepare("delete from signups").run();
  allowed = true;
  resend = 200;
  mails.length = 0;
  env = {
    ...proxy.env,
    DB: db,
    STAGE: "production",
    DOOR: "open",
    SITE_URL: SITE,
    MAIL_FROM: "CELLR <hello@site.example>",
    RESEND_API_KEY: "test-key",
    LIMIT: { limit: async () => ({ success: allowed }) },
    ASSETS: { fetch: async () => new Response("page") },
  } as unknown as Env;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    expect(url).toBe("https://api.resend.com/emails");
    if (resend === 200) mails.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: resend });
  });
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ask = async (path: string, init: RequestInit = {}) => {
  const answer = await worker.fetch?.(
    new Request(SITE + path, init) as Parameters<NonNullable<typeof worker.fetch>>[0],
    env,
  );
  if (!answer) throw new Error("no answer");
  return answer;
};
const post = async (path: string, body: unknown) => {
  const answer = await ask(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: answer.status, data: (await answer.json()) as Record<string, unknown> };
};
const join = (email: string, more = {}) => post("/api/waitlist", { email, website: "", ...more });
const row = (email: string) =>
  db.prepare("select * from signups where email = ?1").bind(email).first<list.Signup>();
const link = async (email: string) => (await row(email))?.link ?? "";
const fill = async (n: number) => {
  for (let i = 1; i <= n; i++) await list.add(db, `p${i}@example.com`, Date.now());
};
const everyHour = () => worker.scheduled?.({} as ScheduledController, env);

describe("signing up", () => {
  it("gives the first number, sends one e-mail and counts for everyone", async () => {
    const { status, data } = await join("  Ann@Example.com ");
    expect(status).toBe(200);
    expect(data).toMatchObject({
      total: 100,
      taken: [1],
      known: false,
      mailed: true,
      me: { founder: 1, confirmed: false },
    });
    expect(mails).toHaveLength(1);
    expect(mails[0]?.to).toEqual(["ann@example.com"]);
    expect(mails[0]?.text).toContain(`${SITE}/#confirm=${await link("ann@example.com")}`);
    expect(mails[0]?.headers["List-Unsubscribe"]).toContain(`${SITE}/api/waitlist/leave?link=`);
    expect(data).not.toHaveProperty("previewLink");
  });

  it("gives everyone in a rush a number of their own, and never more than a hundred", async () => {
    await fill(90);
    const all = await Promise.all(
      Array.from({ length: 20 }, (_, i) => list.add(db, `rush${i}@example.com`, Date.now())),
    );
    const numbers = all.map((a) => a.signup.founder).filter((n) => n !== null);
    expect(new Set(numbers).size).toBe(10);
    expect(Math.max(...numbers)).toBe(100);
    expect(await list.takenSpots(db)).toHaveLength(100);
  });

  it("puts number 101 on the normal waitlist", async () => {
    await fill(100);
    const { data } = await join("late@example.com");
    expect(data.me).toEqual({ founder: null, confirmed: false });
    expect(mails[0]?.subject).toBe("Confirm your place on the CELLR waitlist");
  });

  it("tells a stranger nothing about an address that is on the list, and does not flood it", async () => {
    await join("ann@example.com");
    const { data } = await join("ann@example.com");
    expect(data.known).toBe(true);
    expect(data).not.toHaveProperty("key");
    expect(data).not.toHaveProperty("me");
    expect(data.taken).toEqual([1]);
    expect(mails).toHaveLength(1);
    await db.prepare("update signups set mailed_at = mailed_at - ?1").bind(HOUR).run();
    await join("ann@example.com");
    expect(mails).toHaveLength(2);
  });

  it.each([
    "",
    "ann",
    "ann@example",
    "a b@example.com",
    "ann@example.com,bob@example.com",
    null,
    5,
  ])("refuses %j", async (email) => {
    const { status, data } = await post("/api/waitlist", { email });
    expect(status).toBe(400);
    expect(data.error).toBe("email");
  });

  it("lets a script that fills in everything believe it worked", async () => {
    const { status } = await join("bot@example.com", { website: "http://spam.example" });
    expect(status).toBe(200);
    expect(await row("bot@example.com")).toBeNull();
    expect(mails).toHaveLength(0);
  });

  it("refuses too many at once, and a body that is not JSON", async () => {
    allowed = false;
    expect((await join("ann@example.com")).status).toBe(429);
    allowed = true;
    const form = await ask("/api/waitlist", {
      method: "POST",
      body: new URLSearchParams({ email: "a@b.nl" }),
    });
    expect(form.status).toBe(400);
  });

  it("keeps the signup when the e-mail fails, and sends it in the next hourly round", async () => {
    resend = 500;
    const { data } = await join("ann@example.com");
    expect(data.mailed).toBe(false);
    expect(data.me).toMatchObject({ founder: 1 });
    resend = 200;
    await everyHour();
    expect(mails).toHaveLength(1);
    await everyHour();
    expect(mails).toHaveLength(1);
  });
});

describe("the links in the e-mail", () => {
  it("confirms, also a second time, and the browser finds its spot again", async () => {
    await join("ann@example.com");
    const first = await post("/api/waitlist/confirm", { link: await link("ann@example.com") });
    expect(first.data.me).toEqual({ founder: 1, confirmed: true });
    const again = await post("/api/waitlist/confirm", { link: await link("ann@example.com") });
    expect(again.data.me).toEqual({ founder: 1, confirmed: true });
    const back = await ask("/api/waitlist", { headers: { "x-cellr-key": String(first.data.key) } });
    expect(await back.json()).toMatchObject({ me: { founder: 1, confirmed: true } });
  });

  it("does not know a made-up link", async () => {
    expect((await post("/api/waitlist/confirm", { link: "nope" })).status).toBe(404);
    expect((await post("/api/waitlist/leave", { link: "nope" })).status).toBe(404);
  });

  it("deletes everything when someone leaves, and the number is free again", async () => {
    await join("ann@example.com");
    await join("bob@example.com");
    expect(
      (await post("/api/waitlist/leave", { link: await link("ann@example.com") })).data.taken,
    ).toEqual([2]);
    expect(await row("ann@example.com")).toBeNull();
    expect((await join("cat@example.com")).data.me).toMatchObject({ founder: 1 });
  });

  it("answers the mail program's own unsubscribe button, but not to someone who only opens the address", async () => {
    await join("ann@example.com");
    const address = `/api/waitlist/leave?link=${await link("ann@example.com")}`;
    const opened = await ask(address);
    expect(opened.status).toBe(303);
    expect(opened.headers.get("location")).toContain("/#leave=");
    expect(await row("ann@example.com")).not.toBeNull();
    await ask(address, {
      method: "POST",
      body: new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
    });
    expect(await row("ann@example.com")).toBeNull();
  });
});

describe("the hourly round", () => {
  it("gives a number back after 48 hours, returns one on a late confirmation, and forgets after 14 days", async () => {
    await join("ann@example.com");
    await join("bob@example.com");
    await post("/api/waitlist/confirm", { link: await link("bob@example.com") });
    const age = (hours: number) =>
      db
        .prepare("update signups set created_at = ?1, mailed_at = ?1")
        .bind(Date.now() - hours * HOUR)
        .run();
    await age(47);
    await everyHour();
    expect(await list.takenSpots(db)).toEqual([1, 2]);
    await age(49);
    await everyHour();
    expect(await list.takenSpots(db)).toEqual([2]);
    await join("cat@example.com");
    const late = await post("/api/waitlist/confirm", { link: await link("ann@example.com") });
    expect(late.data.me).toEqual({ founder: 3, confirmed: true });
    await join("dan@example.com");
    await age(15 * 24);
    await everyHour();
    expect(await row("dan@example.com")).toBeNull();
    expect(await row("ann@example.com")).not.toBeNull();
  });
});

describe("the question after signing up", () => {
  it("keeps one of three answers, for whoever has the key", async () => {
    const { data } = await join("ann@example.com");
    expect((await post("/api/waitlist/cellar", { key: data.key, size: "25-100" })).status).toBe(
      200,
    );
    expect(await row("ann@example.com")).toMatchObject({ cellar: "25-100" });
    expect((await post("/api/waitlist/cellar", { key: data.key, size: "a lot" })).status).toBe(400);
    expect((await post("/api/waitlist/cellar", { key: "nope", size: "25-100" })).status).toBe(404);
  });
});

describe("production's door", () => {
  it.each([undefined, "", "closed", "Open"])("is closed when it says %j", async (door) => {
    env = { ...env, DOOR: door, PREVIEW_PASSWORD: "open sesame" } as unknown as Env;
    expect((await ask("/")).status).toBe(401);
    expect((await ask("/api/waitlist")).status).toBe(401);
    env = { ...env, PREVIEW_PASSWORD: undefined } as unknown as Env;
    expect((await ask("/")).status).toBe(503);
  });

  it("lets everyone in when it is open, and a preview is never open", async () => {
    const page = await ask("/");
    expect(page.status).toBe(200);
    expect(page.headers.get("x-robots-tag")).toBeNull();
    env = { ...env, STAGE: "preview" } as unknown as Env;
    expect((await ask("/")).status).toBe(503);
  });
});

describe("the private preview", () => {
  const login = (password: string) => ask("/preview-login", { method: "POST", body: password });
  const cookie = async () =>
    (await login("open sesame")).headers.get("set-cookie")?.split(";")[0] ?? "";
  const html = { accept: "text/html,*/*" };
  beforeEach(() => {
    env = {
      ...env,
      STAGE: "preview",
      PREVIEW_PASSWORD: "open sesame",
      RESEND_API_KEY: undefined,
    } as unknown as Env;
  });

  it("shows a page that asks for the password, and keeps the list and the files closed", async () => {
    const door = await ask("/", { headers: html });
    expect(door.status).toBe(401);
    expect(door.headers.get("www-authenticate")).toBeNull(); // no login window of the browser
    expect(await door.text()).toContain("not open yet");
    expect((await ask("/api/waitlist")).status).toBe(401);
    expect((await ask("/", { headers: { cookie: "__Host-cellr-preview=made-up" } })).status).toBe(
      401,
    );
  });

  it("lets in who knows the password, however a phone writes it, and nobody else", async () => {
    expect((await login("wrong")).status).toBe(401);
    expect((await login("")).status).toBe(401);
    expect((await login(" Open sesame ")).status).toBe(204);
    const inside = await ask("/", { headers: { ...html, cookie: await cookie() } });
    expect(await inside.text()).toBe("page");
    expect(inside.headers.get("x-robots-tag")).toContain("noindex");
    allowed = false;
    expect((await login("open sesame")).status).toBe(429);
  });

  it("ends every visit when the password changes, and is closed without one", async () => {
    const old = await cookie();
    env = { ...env, PREVIEW_PASSWORD: "another" } as unknown as Env;
    expect((await ask("/", { headers: { cookie: old } })).status).toBe(401);
    env = { ...env, PREVIEW_PASSWORD: undefined } as unknown as Env;
    expect((await ask("/", { headers: { cookie: old } })).status).toBe(503);
  });

  it("hands over the confirmation link itself while no e-mail is set up", async () => {
    const answer = await ask("/api/waitlist", {
      method: "POST",
      headers: { cookie: await cookie(), "content-type": "application/json" },
      body: JSON.stringify({ email: "ann@example.com" }),
    });
    expect(await answer.json()).toMatchObject({
      mailed: false,
      previewLink: `/#confirm=${await link("ann@example.com")}`,
    });
  });
});
