import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  test,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import {
  api,
  APP_URL,
  confirmAge,
  onboardCreate,
  PUBLISHABLE_KEY,
  sessionToken,
  signIn,
  sql,
  STACK,
  uniqueEmail,
} from "./helpers";

const shot = (name: string) => `test-results/shots/${name}.png`;
const project = () => test.info().project.name;

async function newPerson(browser: Browser, label: string) {
  // A second person gets the same device emulation (phone or desktop) as the project under test.
  const context = await browser.newContext(test.info().project.use as BrowserContextOptions);
  const page = await context.newPage();
  const email = uniqueEmail(label);
  return { context, page, email };
}

async function audit(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return results.violations.map(
    (v) => `${v.id}: ${v.help} (${v.nodes.length}) — ${v.nodes[0]?.target.join(" ")}`,
  );
}

test.describe("first run", () => {
  test("a new person signs up, creates a household, names themselves and lands on Home", async ({
    page,
  }) => {
    const email = uniqueEmail("joost");
    await signIn(page, email);
    await expect(page).toHaveURL(/\/onboarding$/);
    await page.screenshot({ path: shot(`onboarding-age-${project()}`) });
    // Without the tick nobody goes on, and it says why.
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "Confirm that you are 18 or older to go on.",
    );
    await expect(page.getByRole("heading", { name: "Who shares this cellar?" })).toHaveCount(0);

    await onboardCreate(page, "Joost & Merel", "Joost");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      /Good (morning|afternoon|evening), Joost/,
    );
    await expect(page.getByText("What should we drink tonight?")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your cellar starts here." })).toBeVisible();
    await page.screenshot({ path: shot(`home-${project()}`), fullPage: true });

    // What the database ended up holding (real Postgres, through real PostgREST + RLS):
    const [row] = await sql<{
      name: string;
      role: string;
      display_name: string;
      active: boolean;
      currency: string;
    }>(
      `select h.name, m.role, p.display_name, (p.active_household_id = h.id) as active, h.currency
         from auth.users u join public.profiles p on p.id = u.id
         join public.household_members m on m.user_id = u.id join public.households h on h.id = m.household_id
        where u.email = $1`,
      [email],
    );
    expect(row).toEqual({
      name: "Joost & Merel",
      role: "owner",
      display_name: "Joost",
      active: true,
      currency: "EUR",
    });

    // …and the product events that flow produced (fire-and-forget, so give them a moment to land).
    await expect
      .poll(
        async () =>
          (
            await sql<{ name: string }>(
              "select e.name from public.analytics_events e join auth.users u on u.id = e.user_id where u.email = $1 order by e.name",
              [email],
            )
          ).map((r) => r.name),
        { timeout: 5000 },
      )
      .toEqual(["account_created", "household_created"]);
  });

  test("signing out ends the session, and protected pages send you back to sign in", async ({
    page,
  }) => {
    await signIn(page, uniqueEmail("out"));
    await onboardCreate(page, "Solo", "Sam");
    await page.getByRole("link", { name: "Profile" }).first().click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await page.goto("/profile");
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fprofile$/);
  });

  test("a signed-in person visiting /sign-in is sent home", async ({ page }) => {
    await signIn(page, uniqueEmail("again"));
    await onboardCreate(page, "Home", "Hana");
    await page.goto("/sign-in");
    await expect(page).toHaveURL((url) => url.pathname === "/");
  });

  test("a wrong sign-in code is explained plainly and the right one still works", async ({
    page,
  }) => {
    const email = uniqueEmail("typo");
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Send me a code" }).click();
    await page.getByLabel("6-digit code").fill("000000");
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "That code didn't work. Check it, or ask for a new one.",
    );
    await page.getByLabel("6-digit code").fill("");
    await page.getByLabel("6-digit code").fill(await (await import("./helpers")).codeFor(email));
    await page.getByTestId("pin-offer").getByRole("button", { name: "Not now" }).click();
    await page.waitForURL(/\/onboarding$/);
  });
});

test.describe("households: invite, join, remove", () => {
  test("an owner invites someone, they join with the code, and the owner can remove them", async ({
    browser,
  }) => {
    const alice = await newPerson(browser, "alice");
    const bob = await newPerson(browser, "bob");
    try {
      // Alice creates the household and an invite.
      await signIn(alice.page, alice.email);
      await onboardCreate(alice.page, "The Cellar", "Alice");
      await alice.page.getByRole("link", { name: "Profile" }).first().click();
      await expect(alice.page.getByRole("heading", { name: "The Cellar" })).toBeVisible();
      await alice.page.getByRole("button", { name: "Invite someone" }).click();
      const dialog = alice.page.getByRole("dialog", { name: "Invite to The Cellar" });
      const codeText = dialog.locator("[aria-label='Invite code']");
      await expect(codeText).toHaveText(/^[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}$/);
      const code = (await codeText.textContent())!;
      await alice.page.screenshot({ path: shot(`invite-sheet-${project()}`) });
      await alice.page.keyboard.press("Escape");

      // Bob joins with that code (typed in capitals, as someone might read it out).
      await signIn(bob.page, bob.email);
      await confirmAge(bob.page);
      await bob.page.getByRole("radio", { name: "Join with a code" }).click();
      await bob.page.getByLabel("Invite code").fill(code.toUpperCase());
      await bob.page.getByRole("button", { name: "Join household" }).click();
      await expect(
        bob.page.getByRole("heading", { name: "What should we call you?" }),
      ).toBeVisible();
      await bob.page.getByLabel("Your name").fill("Bob");
      await bob.page.getByRole("button", { name: "Let's go" }).click();
      await bob.page.waitForURL((url) => url.pathname === "/");

      // Alice sees both members; Bob is a plain member and cannot see owner-only controls.
      await alice.page.reload();
      await expect(alice.page.getByText("Bob")).toBeVisible();
      await alice.page.screenshot({ path: shot(`profile-members-${project()}`), fullPage: true });
      await bob.page.getByRole("link", { name: "Profile" }).first().click();
      await expect(bob.page.getByRole("heading", { name: "The Cellar" })).toBeVisible();
      await expect(bob.page.getByText("Alice")).toBeVisible();
      await expect(bob.page.getByRole("button", { name: "Remove" })).toHaveCount(0);

      // Alice removes Bob (with a calm confirmation); Bob is out and is sent back to onboarding.
      await alice.page.getByRole("button", { name: "Remove" }).click();
      await alice.page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
      await expect(alice.page.getByText("Bob")).toHaveCount(0);
      await bob.page.goto("/");
      await expect(bob.page).toHaveURL(/\/onboarding$/);
      // He has a name, so he has been here before: the age question is not asked again.
      await expect(
        bob.page.getByRole("heading", { name: "Who shares this cellar?" }),
      ).toBeVisible();
    } finally {
      await alice.context.close();
      await bob.context.close();
    }
  });

  test("a wrong invite code is refused kindly", async ({ page }) => {
    await signIn(page, uniqueEmail("lost"));
    await confirmAge(page);
    await page.getByRole("radio", { name: "Join with a code" }).click();
    await page.getByLabel("Invite code").fill("0000-0000-0000");
    await page.getByRole("button", { name: "Join household" }).click();
    await expect(page.locator("form").getByRole("alert")).toHaveText(
      "That invite code didn't work. Check it, or ask for a new one.",
    );
  });

  test("the last owner cannot walk away from a household that still has members", async ({
    browser,
  }) => {
    const alice = await newPerson(browser, "owner");
    const token = await sessionToken(uniqueEmail("pal"));
    try {
      await signIn(alice.page, alice.email);
      await onboardCreate(alice.page, "Shared", "Olive");
      const me = await (await alice.page.request.get("/api/v1/me")).json();
      const invite = await (
        await alice.page.request.post(`/api/v1/households/${me.activeHouseholdId}/invites`, {
          data: {},
          headers: { origin: APP_URL },
        })
      ).json();
      const joined = await api(alice.page.request, token, "post", "/households/join", {
        code: invite.code,
      });
      expect(joined.status()).toBe(200);

      await alice.page.getByRole("link", { name: "Profile" }).first().click();
      // The screen doesn't offer what would fail: it says what to do instead.
      await expect(alice.page.getByText(/You're the only owner, and others share/)).toBeVisible();
      await expect(alice.page.getByRole("button", { name: "Leave household" })).toHaveCount(0);
      // And the database still refuses it, in words the person can act on.
      const left = await alice.page.request.delete(
        `/api/v1/households/${me.activeHouseholdId}/members/${me.userId}`,
        { headers: { origin: APP_URL } },
      );
      expect(left.status()).toBe(409);
      expect((await left.json()).error.message).toMatch(/last owner/);
    } finally {
      await alice.context.close();
    }
  });
});

/**
 * The allowlist is ONE table for the whole database, and the rest of the suite signs people up while these tests
 * run (in other workers, and in the other project). A non-empty list closes sign-up for everyone who is not on it.
 * So a gate test:
 *  - puts its own marker on the list first (which is what makes the list non-empty for as long as it runs);
 *  - also admits everyone the suite itself creates: `…@example.test` (uniqueEmail) and the fixed admin of the admin
 *    specs (`…@cellr.invalid`);
 *  - takes its marker away again, and the suite's entries with it unless another gate test is still running. An
 *    empty list means "open to all", which is what every other spec expects.
 * Before this, the entry was left behind for the rest of the run, and every admin spec that came later failed with
 * `signup_closed` (the database refuses the admin's insert, also when the admin already exists).
 */
const SUITE_SIGNUPS = ["@example.test", "@cellr.invalid"];
/** Opening and closing happen one at a time across all workers (an advisory lock), each as one transaction. */
const GATE_LOCK = 20261119;
async function withSignupGate(run: () => Promise<void>) {
  // [a-z0-9-] only: it is written into the SQL below (a DO block takes no parameters)
  const marker = `gate-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}@gate.invalid`;
  const entries = SUITE_SIGNUPS.map((e) => `('${e}', 'e2e')`).join(", ");
  await sql(`do $$ begin
    perform pg_advisory_xact_lock(${GATE_LOCK});
    insert into private.allowed_signups (entry, note) values ('${marker}', 'e2e-gate');
    insert into private.allowed_signups (entry, note) values ${entries} on conflict do nothing;
  end $$`);
  try {
    await run();
  } finally {
    await sql(`do $$ begin
      perform pg_advisory_xact_lock(${GATE_LOCK});
      delete from private.allowed_signups where entry = '${marker}';
      delete from private.allowed_signups where note = 'e2e'
         and not exists (select 1 from private.allowed_signups where note = 'e2e-gate');
    end $$`);
  }
}

test.describe("the sign-up gate (private beta)", () => {
  test("only listed addresses can create an account; the message is friendly", async ({ page }) => {
    await withSignupGate(async () => {
      await page.goto("/sign-in");
      await page.getByLabel("Email").fill("stranger@not-on-the-list.test");
      await page.getByRole("button", { name: "Send me a code" }).click();
      await expect(page.locator("form").getByRole("alert")).toHaveText(
        "CELLR is invite-only for now, and this email isn't on the list yet.",
      );

      await page.getByLabel("Email").fill(uniqueEmail("listed"));
      await page.getByRole("button", { name: "Send me a code" }).click();
      await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    });
  });

  test("the database refuses a stranger even when the app is bypassed entirely", async () => {
    await withSignupGate(async () => {
      // Calling Auth directly with the (public) publishable key — exactly what an attacker would do.
      const res = await fetch(`${STACK}/auth/v1/otp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "intruder@evil.test", create_user: true }),
      });
      expect(res.status).toBe(500);
      expect(await sql("select 1 from auth.users where email = 'intruder@evil.test'")).toHaveLength(
        0,
      );
    });
  });

  test("the gate leaves nothing behind: afterwards the list is as the rest of the suite expects it", async () => {
    await withSignupGate(async () => {
      expect(
        await sql("select 1 from private.allowed_signups where note in ('e2e', 'e2e-gate')"),
      ).not.toHaveLength(0);
    });
    // No gate test of THIS worker is running now. Another worker's may be: then its marker is still there and the
    // suite's entries with it, which is equally fine for everyone. Never the suite's entries without a marker.
    const left = await sql<{ note: string }>(
      "select note from private.allowed_signups where note in ('e2e', 'e2e-gate')",
    );
    const markers = left.filter((r) => r.note === "e2e-gate").length;
    if (markers === 0) expect(left).toHaveLength(0);
  });
});

test.describe("native-style API access (bearer token, no cookies)", () => {
  test("two people cannot see or touch each other's households", async ({ request }) => {
    const aliceToken = await sessionToken(uniqueEmail("a"));
    const bobToken = await sessionToken(uniqueEmail("b"));

    const created = await api(request, aliceToken, "post", "/households", {
      name: "Alice only",
      currency: "EUR",
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();

    // Alice sees it; Bob does not, however he asks.
    expect((await api(request, aliceToken, "get", `/households/${id}`)).status()).toBe(200);
    for (const [method, path, body] of [
      ["get", `/households/${id}`],
      ["patch", `/households/${id}`, { name: "pwned" }],
      ["delete", `/households/${id}`],
      ["post", `/households/${id}/invites`, {}],
    ] as const) {
      const res = await api(request, bobToken, method, path, body);
      expect(res.status(), `${method.toUpperCase()} ${path}`).toBe(404);
    }
    const bobHouseholds = await (await api(request, bobToken, "get", "/households")).json();
    expect(bobHouseholds).toEqual([]);
    // …and nothing changed.
    expect(
      await sql<{ name: string }>("select name from public.households where id = $1", [id]),
    ).toEqual([{ name: "Alice only" }]);
  });

  test("an attacker holding their OWN valid session, talking straight to the public REST API, still sees and changes nothing", async ({
    request,
  }) => {
    // The Supabase REST endpoint and publishable key are public by design, so this — not our UI — is the real attack surface.
    const aliceToken = await sessionToken(uniqueEmail("victim"));
    const bobToken = await sessionToken(uniqueEmail("attacker"));
    const { id } = await (
      await api(request, aliceToken, "post", "/households", { name: "Victim House" })
    ).json();
    const aliceId = (
      await sql<{ id: string }>(
        "select user_id as id from public.household_members where household_id = $1",
        [id],
      )
    )[0]!.id;

    const rest = (token: string | null, method: string, path: string, body?: unknown) =>
      fetch(`${STACK}/rest/v1/${path}`, {
        method,
        headers: {
          apikey: PUBLISHABLE_KEY,
          authorization: `Bearer ${token ?? PUBLISHABLE_KEY}`,
          "content-type": "application/json",
          prefer: "return=representation",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const rows = async (res: Response) => (res.ok ? ((await res.json()) as unknown[]) : null);

    // Positive control: the owner CAN read it, so an empty answer for the attacker means something.
    expect(await rows(await rest(aliceToken, "GET", `households?id=eq.${id}`))).toHaveLength(1);
    expect(
      await rows(await rest(aliceToken, "GET", `household_members?household_id=eq.${id}`)),
    ).toHaveLength(1);

    // Reads: nothing, whichever way it is asked.
    expect(await rows(await rest(bobToken, "GET", "households?select=*"))).toEqual([]);
    expect(await rows(await rest(bobToken, "GET", `households?id=eq.${id}`))).toEqual([]);
    expect(
      await rows(await rest(bobToken, "GET", `household_members?household_id=eq.${id}`)),
    ).toEqual([]);
    // Profiles: only the columns a household sees of its members can be asked for (migration 0078), and a stranger gets
    // no row of those either; asking for the whole row is refused, for one's own profile too.
    const visible = `profiles?id=eq.${aliceId}&select=id,display_name,avatar_path,handle,locale,active_household_id`;
    expect(await rows(await rest(aliceToken, "GET", visible))).toHaveLength(1);
    expect(await rows(await rest(bobToken, "GET", visible))).toEqual([]);
    for (const token of [aliceToken, bobToken])
      expect((await rest(token, "GET", `profiles?id=eq.${aliceId}`)).status).toBe(403);

    // Writes: refused outright (no privilege) or filtered to zero rows — never applied.
    const writes = [
      await rest(bobToken, "PATCH", `households?id=eq.${id}`, { name: "pwned" }),
      await rest(bobToken, "DELETE", `households?id=eq.${id}`),
      await rest(bobToken, "PATCH", `profiles?id=eq.${aliceId}&select=id`, {
        display_name: "pwned",
      }),
      await rest(bobToken, "POST", "households", { name: "mine now", created_by: aliceId }),
      await rest(bobToken, "POST", "household_members", {
        household_id: id,
        user_id: aliceId,
        role: "member",
      }),
      await rest(bobToken, "PATCH", `household_members?household_id=eq.${id}`, { role: "member" }),
    ];
    for (const res of writes) {
      const body = res.ok ? ((await res.json()) as unknown[]) : null;
      expect(body === null || body.length === 0, `${res.url} → ${res.status}`).toBe(true);
    }
    expect(
      await sql<{ name: string }>("select name from public.households where id = $1", [id]),
    ).toEqual([{ name: "Victim House" }]);
    expect(
      await sql("select 1 from public.profiles where id = $1 and display_name = 'pwned'", [
        aliceId,
      ]),
    ).toHaveLength(0);
    expect(
      await sql("select 1 from public.household_members where household_id = $1", [id]),
    ).toHaveLength(1);
    expect(await sql("select 1 from public.households where name = 'mine now'")).toHaveLength(0);

    // Anonymous (publishable key only): no table is readable at all.
    for (const table of [
      "households",
      "household_members",
      "profiles",
      "wines",
      "grapes",
      "bottles",
      "cellars",
      "ai_usage",
    ]) {
      const res = await rest(null, "GET", `${table}?select=*&limit=1`);
      expect(res.status, `anon GET ${table}`).toBeGreaterThanOrEqual(400);
    }
    // The sign-up allow-list and rate limiter are not reachable through the REST surface.
    expect(
      (await rest(bobToken, "POST", "rpc/check_signup_allowed", { p_email: "x@y.z" })).status,
    ).toBeGreaterThanOrEqual(400);
    expect((await rest(bobToken, "GET", "rate_events?select=*")).status).toBeGreaterThanOrEqual(
      400,
    );
  });

  test("a plain MEMBER talking straight to the REST API cannot promote themselves, remove the owner, or rewrite the household", async ({
    request,
  }) => {
    const ownerToken = await sessionToken(uniqueEmail("boss"));
    const memberToken = await sessionToken(uniqueEmail("member"));
    const { id } = await (
      await api(request, ownerToken, "post", "/households", { name: "Boss House" })
    ).json();
    const invite = await (
      await api(request, ownerToken, "post", `/households/${id}/invites`, {})
    ).json();
    expect(
      (await api(request, memberToken, "post", "/households/join", { code: invite.code })).status(),
    ).toBe(200);

    const rest = (method: string, path: string, body?: unknown) =>
      fetch(`${STACK}/rest/v1/${path}`, {
        method,
        headers: {
          apikey: PUBLISHABLE_KEY,
          authorization: `Bearer ${memberToken}`,
          "content-type": "application/json",
          prefer: "return=representation",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const changed = async (res: Response) =>
      res.ok ? ((await res.json()) as unknown[]).length : 0;

    const [{ user_id: memberId }] = (await sql<{ user_id: string }>(
      "select user_id from public.household_members where household_id = $1 and role = 'member'",
      [id],
    )) as [{ user_id: string }];

    // Positive control: the member really can see the household and its members through REST.
    expect(
      (await (await rest("GET", `household_members?household_id=eq.${id}`)).json()) as unknown[],
    ).toHaveLength(2);

    const attempts: Array<[string, Response]> = [
      [
        "promote self to owner",
        await rest("PATCH", `household_members?household_id=eq.${id}&user_id=eq.${memberId}`, {
          role: "owner",
        }),
      ],
      [
        "demote everyone",
        await rest("PATCH", `household_members?household_id=eq.${id}`, { role: "member" }),
      ],
      [
        "remove the owner",
        await rest("DELETE", `household_members?household_id=eq.${id}&role=eq.owner`),
      ],
      [
        "rename the household",
        await rest("PATCH", `households?id=eq.${id}`, { name: "Member House" }),
      ],
      ["change the currency", await rest("PATCH", `households?id=eq.${id}`, { currency: "USD" })],
      ["delete the household", await rest("DELETE", `households?id=eq.${id}`)],
      ["list the owner's invites", await rest("GET", `household_invites?household_id=eq.${id}`)],
      [
        "insert an invite",
        await rest("POST", "household_invites", {
          household_id: id,
          code_hash: "x",
          expires_at: "2099-01-01",
          created_by: memberId,
        }),
      ],
    ];
    for (const [what, res] of attempts)
      expect(await changed(res), `${what} → HTTP ${res.status}`).toBe(0);

    const [h] = await sql<{ name: string; currency: string }>(
      "select name, currency from public.households where id = $1",
      [id],
    );
    expect(h).toEqual({ name: "Boss House", currency: "EUR" });
    const roles = await sql<{ role: string }>(
      "select role from public.household_members where household_id = $1 order by role",
      [id],
    );
    expect(roles.map((r) => r.role)).toEqual(["owner", "member"]); // enum order: owner, member
  });

  test("product events are first-party: allow-listed names only, no personal data, and floods are limited", async ({
    request,
  }) => {
    const email = uniqueEmail("events");
    const token = await sessionToken(email);

    const ok = await api(request, token, "post", "/events", {
      name: "bottle_added",
      props: { source: "scan", count: 2 },
    });
    expect(ok.status()).toBe(204);
    const [stored] = await sql<{ name: string; props: Record<string, unknown> }>(
      "select e.name, e.props from public.analytics_events e join auth.users u on u.id = e.user_id where u.email = $1",
      [email],
    );
    expect(stored).toMatchObject({ name: "bottle_added", props: { source: "scan", count: 2 } });

    for (const bad of [
      { name: "user_clicked_something" },
      { name: "bottle_added", props: { who: "someone@example.com" } },
      { name: "bottle_added", props: { nested: { a: 1 } } },
      { name: "bottle_added", householdId: "not-a-uuid" },
    ]) {
      expect(
        (await api(request, token, "post", "/events", bad)).status(),
        JSON.stringify(bad),
      ).toBe(422);
    }
    // no origin and no token: refused outright
    expect(
      (await request.post("/api/v1/events", { data: { name: "bottle_added" } })).status(),
    ).toBe(403);

    // The table has no IP / user-agent columns at all — there is nothing to leak.
    const columns = await sql<{ column_name: string }>(
      "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'analytics_events'",
    );
    expect(columns.map((c) => c.column_name).sort()).toEqual([
      "at",
      "household_id",
      "id",
      "name",
      "props",
      "user_id",
    ]);

    // 120 per minute, then a polite 429 (one already spent above).
    let limited = 0;
    for (let i = 0; i < 125; i++) {
      const res = await api(request, token, "post", "/events", { name: "drink_soon_viewed" });
      if (res.status() === 429) limited++;
    }
    expect(limited).toBeGreaterThanOrEqual(5);
  });

  test("a garbage or missing token is a clean 401", async ({ request }) => {
    expect(
      (
        await request.get("/api/v1/me", { headers: { authorization: "Bearer not.a.token" } })
      ).status(),
    ).toBe(401);
    expect((await request.get("/api/v1/me")).status()).toBe(401);
  });

  test("guessing invite codes is rate limited after ten tries, and each guess counts", async ({
    request,
  }) => {
    const token = await sessionToken(uniqueEmail("guesser"));
    for (let i = 0; i < 10; i++) {
      const res = await api(request, token, "post", "/households/join", {
        code: `${String(i).padStart(12, "0")}`,
      });
      expect(res.status()).toBe(422);
      expect((await res.json()).error.code).toBe("INVITE_INVALID");
    }
    const blocked = await api(request, token, "post", "/households/join", { code: "ffffffffffff" });
    expect(blocked.status()).toBe(429);
    expect((await blocked.json()).error.code).toBe("RATE_LIMITED");
  });

  test("a member can leave, an owner can delete, and validation errors are human", async ({
    request,
  }) => {
    const token = await sessionToken(uniqueEmail("owner"));
    const { id } = await (
      await api(request, token, "post", "/households", { name: "Temp" })
    ).json();
    expect(
      (await api(request, token, "patch", `/households/${id}`, { name: "   " })).status(),
    ).toBe(422);
    expect((await api(request, token, "patch", `/households/${id}`, {})).status()).toBe(422);
    expect(
      (await api(request, token, "patch", `/households/${id}`, { name: "Renamed" })).status(),
    ).toBe(200);
    expect((await api(request, token, "delete", `/households/${id}`)).status()).toBe(204);
    expect((await api(request, token, "get", `/households/${id}`)).status()).toBe(404);
  });
});

test.describe("signed-in appearance", () => {
  test("Light/Dark choice is remembered by the server (no flash) and the screens pass the accessibility audit", async ({
    page,
  }) => {
    await signIn(page, uniqueEmail("theme"));
    await onboardCreate(page, "Theme House", "Tess");
    await page.getByRole("link", { name: "Profile" }).first().click();

    await page.getByRole("radio", { name: "Light" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light"); // rendered by the server from the cookie
    await expect(page.getByRole("radio", { name: "Light" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await page.screenshot({ path: shot(`profile-light-${project()}`), fullPage: true });
    expect(await audit(page)).toEqual([]);

    await page.getByRole("radio", { name: "Dark" }).click();
    await page.screenshot({ path: shot(`profile-dark-${project()}`), fullPage: true });
    expect(await audit(page)).toEqual([]);

    for (const [name, path] of [
      ["home", "/"],
      ["cellar", "/cellar"],
      ["scan", "/scan"],
      ["sommelier", "/sommelier"],
    ] as const) {
      await page.goto(path);
      await page.screenshot({ path: shot(`${name}-dark-${project()}`), fullPage: true });
      expect(await audit(page), name).toEqual([]);
    }
  });

  test("the navigation marks where you are and works from the keyboard", async ({ page }) => {
    await signIn(page, uniqueEmail("nav"));
    await onboardCreate(page, "Nav House", "Nova");
    const nav = page.getByRole("navigation", { name: "Main" }).filter({ visible: true });
    await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    await nav.getByRole("link", { name: "Cellar" }).click();
    await expect(page).toHaveURL(/\/cellar$/);
    await expect(nav.getByRole("link", { name: "Cellar" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "Home" })).not.toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});
