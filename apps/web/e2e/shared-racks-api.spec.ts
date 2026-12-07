import { expect, test, type APIRequestContext } from "@playwright/test";
import {
  APP_URL,
  FEATURES_URL,
  PREVIEW_URL,
  bearer,
  sessionToken,
  sql,
  stamp,
  uniqueEmail,
  wineBody,
} from "./helpers";

/**
 * Shared racks (ADR-010, migration 0066): the API, end to end. Every request goes through the app (Next.js) to the
 * real PostgREST and Postgres of the local stack, AS the signed-in person: the database's own functions decide who
 * may do what, not a mock. People here are three (or more) accounts, each with a household of their own.
 *
 * The three test servers (playwright.config.ts) are the states of the switch:
 *   3100  CELLR_SHARED_RACKS unset                       closed: 404, as if the API did not exist
 *   3101  "1", on an unmarked production build           closed all the same: never on production; also for
 *         (and a pilot list)                            the pilot's own listed person (not the authorized release)
 *   3102  "1", on a Vercel preview (the local stack)     open, and writing
 * Not a browser test: the phone project would only run the same requests again.
 */
test.skip(({ isMobile }) => isMobile, "HTTP only: the desktop project");
test.setTimeout(120_000);

const UNSET = APP_URL;
/** The one person playwright.config.ts names in CELLR_SHARED_RACKS_PILOT_USER_IDS (on the production build only). */
const PILOT_ID = "00000000-0000-4000-8000-0000005a1107";
const PRODUCTION_BUILD = FEATURES_URL;
const OPEN = PREVIEW_URL;

type Method = "get" | "post" | "patch" | "put" | "delete";
type Body = Record<string, unknown>;

async function call<T = Body>(
  request: APIRequestContext,
  base: string,
  token: string,
  method: Method,
  path: string,
  data?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await request[method](`${base}/api/v1${path}`, {
    headers: { ...bearer(token), ...headers },
    ...(data === undefined ? {} : { data }),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status(), body: body as T, text };
}

const RACK_5X12 = {
  structure: { template: "rack_classic", rows: 5, cols: 12, cellCapacity: 1, zones: [] },
  appearance: { v: 1, material: "wood", color: "oak", lighting: "none", door: "none" },
};
const spot = (row: number, col: number, index = 1) => ({ row, col, index });

/** A person with a household of their own, a name, and bottles when asked (all through the API, as a native app). */
async function person(request: APIRequestContext, name: string) {
  const email = uniqueEmail(name.toLowerCase());
  const token = await sessionToken(email);
  const as = <T = Body>(
    method: Method,
    path: string,
    data?: unknown,
    headers?: Record<string, string>,
  ) => call<T>(request, OPEN, token, method, path, data, headers);
  const household = await as<{ id: string }>("post", "/households", {
    name: `${name} home ${stamp()}`,
  });
  expect(household.status, "household").toBe(201);
  const [user] = await sql<{ id: string; friend_code: string }>(
    "update public.profiles set display_name = $2 where id = (select id from auth.users where email = $1) returning id, friend_code",
    [email, name],
  );
  /** Bottles of one new wine of this person's own, without a place (or in a private place of theirs). */
  const bottles = async (
    quantity: number,
    wine = `${name}'s wine ${stamp()}`,
    locationId: string | null = null,
  ) => {
    const made = await as<{ id: string }>("post", "/wines", { ...wineBody, name: wine });
    expect(made.status, "wine").toBe(201);
    const added = await as<{ bottleIds: string[] }>("post", "/bottles", {
      wineId: made.body.id,
      year: 2019,
      quantity,
      locationId,
    });
    expect(added.status, "bottles").toBe(201);
    return added.body.bottleIds;
  };
  return {
    name,
    email,
    token,
    userId: user!.id,
    friendCode: user!.friend_code,
    householdId: household.body.id,
    as,
    bottles,
    /** The same person against another of the test servers. */
    on: <T = Body>(base: string, method: Method, path: string, data?: unknown) =>
      call<T>(request, base, token, method, path, data),
  };
}
type Person = Awaited<ReturnType<typeof person>>;

/** `owner` makes a rack and the others join it, the way the product does: found by friend code, invited, accepted. */
async function rackOf(owner: Person, others: Person[], name = `Office rack ${stamp()}`) {
  const made = await owner.as<{ id: string }>("post", "/shared-racks", { name, ...RACK_5X12 });
  expect(made.status, "rack").toBe(201);
  for (const other of others) {
    const found = await owner.as<{ person: { userId: string } | null }>(
      "get",
      `/friends/search?q=${other.friendCode}`,
    );
    expect(found.body.person?.userId, "found by friend code").toBe(other.userId);
    const invited = await owner.as<{ invitationId: string }>(
      "post",
      `/shared-racks/${made.body.id}/invitations`,
      { userId: found.body.person!.userId },
    );
    expect(invited.status, "invited").toBe(201);
    const accepted = await other.as(
      "post",
      `/shared-racks/invitations/${invited.body.invitationId}`,
      {
        accept: true,
      },
    );
    expect(accepted.status, "accepted").toBe(200);
  }
  return made.body.id;
}

type Shown = {
  placementId: string;
  bottleId: string | null;
  row: number;
  col: number;
  index: number;
  owner: { userId: string | null; name: string | null; isMember: boolean };
  mine: boolean;
  wineName: string;
};
const shown = async (who: Person, rack: string, query = "") =>
  (await who.as<{ bottles: Shown[] }>("get", `/shared-racks/${rack}/bottles${query}`)).body.bottles;
const place = (who: Person, rack: string, bottleId: string, to: ReturnType<typeof spot>) =>
  who.as<{ placementId: string; outcome: string }>("post", `/shared-racks/${rack}/bottles`, {
    bottleId,
    to,
  });
const occupancy = (rack: string) =>
  sql<{ id: string; bottle_id: string; owner_user_id: string; loc_row: number; loc_col: number }>(
    "select id, bottle_id, owner_user_id, loc_row, loc_col from private.shared_rack_placements where rack_id = $1 order by loc_row, loc_col",
    [rack],
  );
const history = (rack: string) =>
  sql<{ event_type: string; actor_id: string | null; owner_id: string | null }>(
    "select event_type, actor_id, owner_id from private.shared_rack_events where rack_id = $1 order by seq",
    [rack],
  );

test.describe("the switch", () => {
  test("closed unless switched on, and closed on a production build whatever is set: every route is 404", async ({
    request,
  }) => {
    const ann = await person(request, "Ann");
    const rack = await rackOf(ann, []);
    const [bottle] = await ann.bottles(1);
    const placed = await place(ann, rack, bottle!, spot(1, 1));
    expect(placed.status).toBe(201);
    const id = "3f0e1c62-58a7-4a39-9d0b-7a4f2a1c9e10";
    const routes: Array<[Method, string, unknown?]> = [
      ["get", "/shared-racks"],
      ["post", "/shared-racks", { name: "x", ...RACK_5X12 }],
      ["post", "/shared-racks", { nonsense: true }],
      ["get", "/shared-racks/invitations"],
      ["post", `/shared-racks/invitations/${id}`, { accept: true }],
      ["delete", `/shared-racks/invitations/${id}`],
      ["get", "/shared-racks/bottles"],
      ["delete", `/shared-racks/bottles/${bottle}`],
      ["get", `/shared-racks/${rack}`],
      ["patch", `/shared-racks/${rack}`, { name: "x" }],
      ["delete", `/shared-racks/${rack}`],
      ["post", `/shared-racks/${rack}/restore`],
      ["put", `/shared-racks/${rack}/layout`, RACK_5X12],
      ["get", `/shared-racks/${rack}/members`],
      ["patch", `/shared-racks/${rack}/members/${ann.userId}`, { role: "member" }],
      ["delete", `/shared-racks/${rack}/members/${id}`],
      ["post", `/shared-racks/${rack}/leave`],
      ["get", `/shared-racks/${rack}/invitations`],
      ["post", `/shared-racks/${rack}/invitations`, { userId: id }],
      ["get", `/shared-racks/${rack}/bottles`],
      ["post", `/shared-racks/${rack}/bottles`, { bottleId: bottle, to: spot(1, 2) }],
      [
        "post",
        `/shared-racks/${rack}/bottles/${placed.body.placementId}/move`,
        { from: spot(1, 1), to: spot(2, 2) },
      ],
      [
        "post",
        `/shared-racks/${rack}/bottles/${placed.body.placementId}/take-out`,
        { from: spot(1, 1) },
      ],
      ["get", `/shared-racks/${rack}/events`],
    ];
    for (const base of [UNSET, PRODUCTION_BUILD])
      for (const [method, path, data] of routes)
        expect((await ann.on(base, method, path, data)).status, `${base} ${method} ${path}`).toBe(
          404,
        );
    // and nothing of it happened: the rack is as it was
    expect(await occupancy(rack)).toHaveLength(1);
    expect(
      (await ann.as<{ name: string; archived: boolean }>("get", `/shared-racks/${rack}`)).body,
    ).toMatchObject({
      archived: false,
      memberCount: 1,
    });
    // someone who is not signed in is asked to sign in, as everywhere
    const anonymous = await request.get(`${OPEN}/api/v1/shared-racks`, {
      headers: { origin: OPEN },
    });
    expect(anonymous.status()).toBe(401);
  });

  test("the closed production pilot: a listed person gets nothing on a build that is not the authorized release, and nobody else does either", async ({
    request,
  }) => {
    // playwright.config.ts lists exactly this person in CELLR_SHARED_RACKS_PILOT_USER_IDS on the production build
    // (3101). The pilot opens only on the AUTHORIZED production release (a Vercel production deployment declaring its
    // production database), which a local server can never be: so 404 there, for the listed person too.
    const email = "shared-racks-pilot@cellr.invalid";
    await sql("insert into auth.users (id, email) values ($1, $2) on conflict do nothing", [
      PILOT_ID,
      email,
    ]);
    const pilot = await sessionToken(email);
    const ann = await person(request, "Ann");
    const rack = await rackOf(ann, []);
    for (const token of [pilot, ann.token])
      for (const [method, path, data] of [
        ["get", "/shared-racks"],
        ["post", "/shared-racks", { name: "Pilot rack", ...RACK_5X12 }],
        ["get", "/shared-racks/invitations"],
        ["get", "/shared-racks/bottles"],
        ["get", `/shared-racks/${rack}`],
        ["get", `/shared-racks/${rack}/events`],
      ] as Array<[Method, string, unknown?]>)
        expect(
          (await call(request, PRODUCTION_BUILD, token, method, path, data)).status,
          `${token === pilot ? "pilot" : "not listed"} ${method} ${path}`,
        ).toBe(404);
    // the preview is unchanged by the list: open for the listed person and for anyone else
    expect((await call(request, OPEN, pilot, "get", "/shared-racks")).status).toBe(200);
    expect((await ann.as("get", "/shared-racks")).status).toBe(200);
  });

  test("the preview server says what it offers", async ({ request }) => {
    const ann = await person(request, "Ann");
    const list = await ann.as("get", "/shared-racks");
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ version: 1, writes: true, depthPlacement: false, racks: [] });
  });
});

test.describe("three households, one rack", () => {
  test("two people edit one rack: each bottle keeps its owner, and the history says who did what", async ({
    request,
  }) => {
    const [ann, bob, cy] = await Promise.all([
      person(request, "Ann"),
      person(request, "Bob"),
      person(request, "Cy"),
    ]);
    const rack = await rackOf(ann, [bob, cy]);

    const members = await cy.as<{
      members: Array<{ displayName: string; role: string; isMe: boolean }>;
    }>("get", `/shared-racks/${rack}/members`);
    expect(members.body.members.map((m) => [m.displayName, m.role, m.isMe])).toEqual([
      ["Ann", "owner", false],
      ["Bob", "member", false],
      ["Cy", "member", true],
    ]);

    const [annBottle] = await ann.bottles(1, "Ann Riesling");
    const [bobBottle] = await bob.bottles(1, "Bob Barolo");
    const [cyBottle] = await cy.bottles(1, "Cy Chenin");
    const a = await place(ann, rack, annBottle!, spot(1, 1));
    const b = await place(bob, rack, bobBottle!, spot(1, 2));
    const c = await place(cy, rack, cyBottle!, spot(5, 12));
    expect([a.status, b.status, c.status]).toEqual([201, 201, 201]);

    // everyone sees the same rack, every bottle with its owner; only one's own bottle comes with its id
    for (const who of [ann, bob, cy]) {
      const seen = await shown(who, rack);
      expect(seen.map((s) => [s.wineName, s.owner.name, s.row, s.col, s.index])).toEqual([
        ["Ann Riesling", "Ann", 1, 1, 1],
        ["Bob Barolo", "Bob", 1, 2, 1],
        ["Cy Chenin", "Cy", 5, 12, 1],
      ]);
      expect(seen.filter((s) => s.mine).map((s) => s.owner.name)).toEqual([who.name]);
      expect(seen.filter((s) => s.bottleId !== null).map((s) => s.owner.name)).toEqual([who.name]);
    }
    expect((await shown(ann, rack, `?owner=${bob.userId}`)).map((s) => s.wineName)).toEqual([
      "Bob Barolo",
    ]);
    const view = await bob.as<{ rack: Body }>("get", `/shared-racks/${rack}/bottles`);
    expect(view.body.rack).toMatchObject({
      role: "member",
      templateId: "rack_classic",
      rows: 5,
      cols: 12,
      capacity: 60,
      occupied: 3,
      free: 57,
      memberCount: 3,
      myBottleCount: 1,
      arrangementKnown: true,
    });

    // Bob moves Ann's bottle; Cy moves it again from where it is now; Bob's stale view is refused
    const moved = await bob.as("post", `/shared-racks/${rack}/bottles/${a.body.placementId}/move`, {
      from: spot(1, 1),
      to: spot(3, 3),
    });
    expect(moved.status).toBe(200);
    expect(moved.body).toMatchObject({ outcome: "moved", from: spot(1, 1), to: spot(3, 3) });
    expect(
      (
        await cy.as("post", `/shared-racks/${rack}/bottles/${a.body.placementId}/move`, {
          from: spot(3, 3),
          to: spot(4, 4),
        })
      ).status,
    ).toBe(200);
    const stale = await bob.as<{ error: { code: string } }>(
      "post",
      `/shared-racks/${rack}/bottles/${a.body.placementId}/move`,
      { from: spot(3, 3), to: spot(2, 2) },
    );
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe("CONFLICT");
    // a repeat of a move that happened is not an error
    const repeat = await cy.as("post", `/shared-racks/${rack}/bottles/${a.body.placementId}/move`, {
      from: spot(3, 3),
      to: spot(4, 4),
    });
    expect([repeat.status, repeat.body.outcome]).toEqual([200, "already_there"]);
    // onto a taken spot, and outside the rack
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${a.body.placementId}/move`, {
          from: spot(4, 4),
          to: spot(1, 2),
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${a.body.placementId}/move`, {
          from: spot(4, 4),
          to: spot(6, 1),
        })
      ).status,
    ).toBe(422);
    // it is still Ann's bottle, in Ann's household, and Ann's own record of it was not touched
    const [annRow] = await sql<{
      status: string;
      household_id: string;
      location_id: string | null;
    }>("select status, household_id, location_id from public.bottles where id = $1", [annBottle]);
    expect(annRow).toEqual({
      status: "in_cellar",
      household_id: ann.householdId,
      location_id: null,
    });
    expect((await occupancy(rack)).find((p) => p.bottle_id === annBottle)).toMatchObject({
      owner_user_id: ann.userId,
      loc_row: 4,
      loc_col: 4,
    });

    // Cy, a plain member, may not take Bob's bottle out (owner decision 2026-12-06): 403, said as that, nothing changed
    const refused = await cy.as<{ error: { code: string; message: string } }>(
      "post",
      `/shared-racks/${rack}/bottles/${b.body.placementId}/take-out`,
      { from: spot(1, 2) },
    );
    expect(refused.status).toBe(403);
    expect(refused.body.error).toMatchObject({
      code: "FORBIDDEN",
      message: "Only the bottle's owner or an owner of this rack can take it out.",
    });
    expect((await shown(ann, rack)).map((s) => s.wineName)).toEqual([
      "Bob Barolo",
      "Ann Riesling",
      "Cy Chenin",
    ]);
    // Ann, an owner of the rack, takes Bob's bottle out: recorded, and NOT consumed
    const out = await ann.as(
      "post",
      `/shared-racks/${rack}/bottles/${b.body.placementId}/take-out`,
      {
        from: spot(1, 2),
      },
    );
    expect([out.status, out.body.outcome]).toEqual([200, "taken_out"]);
    const [bobRow] = await sql<{ status: string; household_id: string; opened_at: string | null }>(
      "select status, household_id, opened_at from public.bottles where id = $1",
      [bobBottle],
    );
    expect(bobRow).toEqual({ status: "in_cellar", household_id: bob.householdId, opened_at: null });
    expect((await shown(ann, rack)).map((s) => s.wineName)).toEqual(["Ann Riesling", "Cy Chenin"]);
    // a second taking-out of the same bottle is told it is gone
    expect(
      (
        await ann.as("post", `/shared-racks/${rack}/bottles/${b.body.placementId}/take-out`, {
          from: spot(1, 2),
        })
      ).status,
    ).toBe(409);

    // Cy opens their own bottle at home, through the cellar's own API: it leaves the rack, as "opened", by Cy
    expect((await cy.as("patch", `/bottles/${cyBottle}`, { action: "open" })).status).toBe(200);
    expect((await shown(ann, rack)).map((s) => s.wineName)).toEqual(["Ann Riesling"]);

    // the history, chronological, with who did it and whose bottle it was
    type Event = {
      id: string;
      type: string;
      actor: { userId: string | null; name: string | null };
      owner: { userId: string | null; name: string | null } | null;
      subject: { name: string | null } | null;
      wine: { name: string | null } | null;
      from: unknown;
      to: unknown;
      bottleId: string | null;
    };
    const events = await ann.as<{ events: Event[]; nextBefore: string | null }>(
      "get",
      `/shared-racks/${rack}/events?limit=100`,
    );
    expect(events.status).toBe(200);
    expect(events.body.nextBefore).toBeNull();
    const oldestFirst = [...events.body.events].reverse();
    expect(
      oldestFirst.map((e) => [e.type, e.actor.name, e.owner?.name ?? e.subject?.name ?? null]),
    ).toEqual([
      ["rack_created", "Ann", null],
      ["member_joined", "Bob", "Bob"],
      ["member_joined", "Cy", "Cy"],
      ["bottle_placed", "Ann", "Ann"],
      ["bottle_placed", "Bob", "Bob"],
      ["bottle_placed", "Cy", "Cy"],
      ["bottle_moved", "Bob", "Ann"],
      ["bottle_moved", "Cy", "Ann"],
      ["bottle_taken_out", "Ann", "Bob"],
      ["bottle_opened", "Cy", "Cy"],
    ]);
    // newest first, in the database's own order; and named by ids: no number that counts lines is shown (review N-1)
    expect(events.body.events.map((e) => e.id)).toEqual(
      (
        await sql<{ id: string }>(
          "select id from private.shared_rack_events where rack_id = $1 order by seq desc",
          [rack],
        )
      ).map((r) => r.id),
    );
    for (const e of events.body.events)
      expect(Object.keys(e).sort(), "the fields of a line").toEqual(
        [
          "actor",
          "bottleId",
          "detail",
          "from",
          "id",
          "occurredAt",
          "owner",
          "placementId",
          "subject",
          "to",
          "type",
          "wine",
        ].sort(),
      );
    expect(events.text).not.toMatch(/"seq"/);
    expect(oldestFirst[6]).toMatchObject({
      from: spot(1, 1),
      to: spot(3, 3),
      wine: { name: "Ann Riesling" },
    });
    // one's own bottle id only
    expect(
      events.body.events
        .filter((e) => e.bottleId !== null)
        .every((e) => e.owner?.userId === ann.userId),
    ).toBe(true);
    // a page at a time, and filtered
    const page = await bob.as<{ events: Event[]; nextBefore: string | null }>(
      "get",
      `/shared-racks/${rack}/events?limit=4`,
    );
    expect(page.body.events).toHaveLength(4);
    const next = await bob.as<{ events: Event[] }>(
      "get",
      `/shared-racks/${rack}/events?limit=4&before=${page.body.nextBefore}`,
    );
    expect(page.body.nextBefore).toBe(page.body.events[3]!.id);
    expect(next.body.events.map((e) => e.id)).toEqual(
      events.body.events.slice(4, 8).map((e) => e.id),
    );
    const byActor = await bob.as<{ events: Event[] }>(
      "get",
      `/shared-racks/${rack}/events?actor=${cy.userId}`,
    );
    expect(byActor.body.events.map((e) => e.type)).toEqual([
      "bottle_opened",
      "bottle_moved",
      "bottle_placed",
      "member_joined",
    ]);
    const byOwner = await bob.as<{ events: Event[] }>(
      "get",
      `/shared-racks/${rack}/events?owner=${bob.userId}`,
    );
    expect(byOwner.body.events.map((e) => e.type)).toEqual(["bottle_taken_out", "bottle_placed"]);
    const byBottle = await cy.as<{ events: Event[] }>(
      "get",
      `/shared-racks/${rack}/events?placement=${a.body.placementId}`,
    );
    expect(byBottle.body.events.map((e) => e.type)).toEqual([
      "bottle_moved",
      "bottle_moved",
      "bottle_placed",
    ]);
    // by bottle id only for one's own bottle: someone else's bottle id answers nothing
    expect(
      (await ann.as<{ events: Event[] }>("get", `/shared-racks/${rack}/events?bottle=${annBottle}`))
        .body.events,
    ).toHaveLength(3);
    expect(
      (await bob.as<{ events: Event[] }>("get", `/shared-racks/${rack}/events?bottle=${annBottle}`))
        .body.events,
    ).toEqual([]);
    expect((await bob.as("get", `/shared-racks/${rack}/events?limit=1000`)).status).toBe(422);
    // Bob joined after Ann made the rack: his history starts with his joining (owner decision 2026-12-06)
    const bobsAll = await bob.as<{ events: Event[] }>(
      "get",
      `/shared-racks/${rack}/events?limit=100`,
    );
    expect(bobsAll.body.events.at(-1)).toMatchObject({
      type: "member_joined",
      actor: { name: "Bob" },
    });
    expect(bobsAll.body.events.map((e) => e.id)).toEqual(
      events.body.events.slice(0, -1).map((e) => e.id),
    );

    // a plain member takes out their OWN bottle
    const again = await place(bob, rack, bobBottle!, spot(1, 2));
    expect(again.status).toBe(201);
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${again.body.placementId}/take-out`, {
          from: spot(1, 2),
        })
      ).status,
    ).toBe(200);
  });

  test("two people place into the same spot at the same moment: one gets it, the other a clean conflict", async ({
    request,
  }) => {
    const [ann, bob] = await Promise.all([person(request, "Ann"), person(request, "Bob")]);
    const rack = await rackOf(ann, [bob]);
    const annBottles = await ann.bottles(6);
    const bobBottles = await bob.bottles(6);
    for (let round = 0; round < 6; round++) {
      const to = spot(1, round + 1);
      const [x, y] = await Promise.all([
        place(ann, rack, annBottles[round]!, to),
        place(bob, rack, bobBottles[round]!, to),
      ]);
      expect([x.status, y.status].sort(), `round ${round}`).toEqual([201, 409]);
      const lost = x.status === 409 ? x : y;
      expect((lost.body as unknown as { error: Body }).error).toMatchObject({
        code: "CONFLICT",
        retryable: true,
      });
    }
    const rows = await occupancy(rack);
    expect(rows).toHaveLength(6);
    expect(new Set(rows.map((r) => `${r.loc_row}:${r.loc_col}`)).size).toBe(6);
    // exactly one line of history per bottle that got in
    expect((await history(rack)).filter((e) => e.event_type === "bottle_placed")).toHaveLength(6);
    // the one who lost puts their bottle somewhere else
    const loser = rows[0]!.owner_user_id === ann.userId ? bob : ann;
    const spare = (loser === ann ? annBottles : bobBottles)[0]!;
    expect((await place(loser, rack, spare, spot(2, 1))).status).toBe(201);
  });
});

test.describe("what stays private", () => {
  test("a member reaches nothing of another member's own cellar through any route, new or old", async ({
    request,
  }) => {
    const [ann, bob] = await Promise.all([person(request, "Ann"), person(request, "Bob")]);
    const rack = await rackOf(ann, [bob]);
    // Ann's own cellar: a private place, a bottle in the rack and one that is not, with everything private on them
    const privatePlace = await ann.as<{ id: string }>("post", "/storage", {
      label: "ANNPRIVATEPLACE",
      kind: "rack",
      rows: 3,
      cols: 3,
    });
    expect(privatePlace.status).toBe(201);
    const [inRack] = await ann.bottles(1, "Ann Shared Wine");
    const [atHome] = await ann.bottles(1, "ANNPRIVATEWINE", privatePlace.body.id);
    await sql(
      "update public.bottles set purchase_price_cents = 987654, currency = 'EUR', purchased_from = 'ANNSECRETSHOP', notes = 'ANNSECRETNOTE' where id = any($1::uuid[])",
      [[inRack, atHome]],
    );
    // ...with a label photo of her own: label photos are not shared in V1 (owner decision 2026-12-06)
    const [photo] = await sql<{ id: string }>(
      `insert into public.bottle_images (household_id, side, original_path, web_path, width, height, source)
       values ($1::uuid, 'front', $2 || '/labels/ANNPHOTO-orig.jpg', $2 || '/labels/ANNPHOTO-web.jpg', 600, 800, 'user_upload')
       returning id`,
      [ann.householdId, ann.householdId],
    );
    await sql("update public.bottles set front_image_id = $1 where id = $2", [photo!.id, inRack]);
    const placed = await place(ann, rack, inRack!, spot(2, 2));
    expect(placed.status).toBe(201);
    const [annWine] = await sql<{ vintage_id: string; wine_id: string }>(
      "select b.vintage_id, v.wine_id from public.bottles b join public.wine_vintages v on v.id = b.vintage_id where b.id = $1",
      [inRack],
    );

    // everything the shared-rack routes say to Bob, in one text
    const everything = (
      await Promise.all(
        [
          "/shared-racks",
          "/shared-racks?archived=1",
          "/shared-racks/invitations",
          "/shared-racks/bottles",
          `/shared-racks/${rack}`,
          `/shared-racks/${rack}/members`,
          `/shared-racks/${rack}/bottles`,
          `/shared-racks/${rack}/bottles?owner=${ann.userId}`,
          `/shared-racks/${rack}/events?limit=100`,
        ].map(async (path) => {
          const res = await bob.as("get", path);
          expect(res.status, path).toBe(200);
          return res.text;
        }),
      )
    ).join("\n");
    expect(everything).toContain("Ann Shared Wine");
    for (const secret of [
      "ANNSECRET",
      "987654",
      "ANNPRIVATE",
      "ANNPHOTO",
      "/labels/",
      photo!.id,
      ann.householdId,
      privatePlace.body.id,
      inRack!,
      atHome!,
      annWine!.vintage_id,
      annWine!.wine_id,
      ann.email,
    ])
      expect(everything, secret).not.toContain(secret);
    // the projection's fields, exactly
    const [seen] = await shown(bob, rack);
    expect(Object.keys(seen!).sort()).toEqual(
      [
        "bottleId",
        "col",
        "countryCode",
        "formatMl",
        "index",
        "mine",
        "movedAt",
        "owner",
        "placedAt",
        "placedBy",
        "placementId",
        "producer",
        "region",
        "row",
        "type",
        "wineName",
        "year",
      ].sort(),
    );
    expect(seen!.bottleId).toBeNull();

    // the existing routes, with every id Bob could have guessed: Ann's cellar is as closed to him as before
    for (const [method, path, data] of [
      ["patch", `/bottles/${inRack}`, { action: "open" }],
      ["patch", `/bottles/${inRack}`, { action: "remove" }],
      ["patch", `/bottles/${atHome}`, { action: "open" }],
      ["get", `/smart-cellar/bottles/${inRack}`],
      ["get", `/smart-cellar/storage/${privatePlace.body.id}`],
      ["get", `/smart-cellar/storage/${privatePlace.body.id}/bottles`],
      ["post", `/smart-cellar/bottles/${inRack}/move`, { from: null, to: null }],
      ["get", `/friends/${ann.userId}`],
    ] as Array<[Method, string, unknown?]>) {
      const res = await bob.as(method, path, data);
      expect([403, 404, 409], `${method} ${path}`).toContain(res.status);
      expect(res.text, path).not.toContain("ANN");
    }
    // ...and the owner's side of the shared-rack API is not a way in either
    expect((await bob.as("delete", `/shared-racks/bottles/${inRack}`)).status).toBe(404);
    expect((await bob.as("delete", `/shared-racks/bottles/${atHome}`)).status).toBe(404);
    // Bob's own cellar shows none of Ann's bottles, and Ann's are untouched
    expect((await bob.as("get", "/cellar")).text).not.toContain("Ann Shared Wine");
    const rows = await sql<{ status: string; notes: string }>(
      "select status, notes from public.bottles where id = any($1::uuid[])",
      [[inRack, atHome]],
    );
    expect(rows).toEqual([
      { status: "in_cellar", notes: "ANNSECRETNOTE" },
      { status: "in_cellar", notes: "ANNSECRETNOTE" },
    ]);
    expect(await occupancy(rack)).toHaveLength(1);
    // Ann herself still sees her bottle in her own cellar, and that it stands in the rack
    const mine = await ann.as<{
      bottles: Array<{ bottleId: string; hasAccess: boolean; rackId: string; spot: unknown }>;
    }>("get", "/shared-racks/bottles");
    expect(mine.body.bottles).toEqual([
      expect.objectContaining({
        bottleId: inRack,
        hasAccess: true,
        rackId: rack,
        spot: spot(2, 2),
      }),
    ]);
  });

  test("someone who is not a member gets 404 for every route of a rack they know the id of, and changes nothing", async ({
    request,
  }) => {
    const [ann, bob, dee] = await Promise.all([
      person(request, "Ann"),
      person(request, "Bob"),
      person(request, "Dee"),
    ]);
    const rack = await rackOf(ann, [bob]);
    const [annBottle] = await ann.bottles(1);
    const [deeBottle] = await dee.bottles(1);
    const placed = await place(ann, rack, annBottle!, spot(1, 1));
    const invited = await ann.as<{ invitationId: string }>(
      "post",
      `/shared-racks/${rack}/invitations`,
      {
        userId: (await person(request, "Eve")).userId,
      },
    );
    const before = { occupancy: await occupancy(rack), history: await history(rack) };
    const nowhere = "3f0e1c62-58a7-4a39-9d0b-7a4f2a1c9e10";
    for (const target of [rack, nowhere]) {
      const routes: Array<[Method, string, unknown?]> = [
        ["get", `/shared-racks/${target}`],
        ["patch", `/shared-racks/${target}`, { name: "Dee's now" }],
        ["delete", `/shared-racks/${target}`],
        ["post", `/shared-racks/${target}/restore`],
        ["put", `/shared-racks/${target}/layout`, RACK_5X12],
        ["get", `/shared-racks/${target}/members`],
        ["patch", `/shared-racks/${target}/members/${dee.userId}`, { role: "owner" }],
        ["delete", `/shared-racks/${target}/members/${ann.userId}`],
        ["post", `/shared-racks/${target}/leave`],
        ["get", `/shared-racks/${target}/invitations`],
        ["post", `/shared-racks/${target}/invitations`, { userId: dee.userId }],
        ["get", `/shared-racks/${target}/bottles`],
        ["post", `/shared-racks/${target}/bottles`, { bottleId: deeBottle, to: spot(2, 2) }],
        [
          "post",
          `/shared-racks/${target}/bottles/${placed.body.placementId}/move`,
          { from: spot(1, 1), to: spot(2, 2) },
        ],
        [
          "post",
          `/shared-racks/${target}/bottles/${placed.body.placementId}/take-out`,
          { from: spot(1, 1) },
        ],
        ["get", `/shared-racks/${target}/events`],
      ];
      for (const [method, path, data] of routes) {
        const res = await dee.as<{ error: { code: string; message: string } }>(method, path, data);
        expect(res.status, `${method} ${path}`).toBe(404);
        // the same words for a rack that exists and one that does not
        expect(res.body.error.code).toBe("NOT_FOUND");
      }
    }
    // someone else's invitation: not theirs to answer or to cancel
    expect(
      (
        await dee.as("post", `/shared-racks/invitations/${invited.body.invitationId}`, {
          accept: true,
        })
      ).status,
    ).toBe(404);
    expect(
      (await dee.as("delete", `/shared-racks/invitations/${invited.body.invitationId}`)).status,
    ).toBe(404);
    expect(
      (await dee.as<{ racks: unknown[] }>("get", "/shared-racks?archived=1")).body.racks,
    ).toEqual([]);
    expect(
      (await dee.as<{ invitations: unknown[] }>("get", "/shared-racks/invitations")).body
        .invitations,
    ).toEqual([]);
    expect({ occupancy: await occupancy(rack), history: await history(rack) }).toEqual(before);
    expect((await ann.as<{ name: string }>("get", `/shared-racks/${rack}`)).body).toMatchObject({
      memberCount: 2,
    });
  });
});

test.describe("forged ownership and forged actors", () => {
  test("nobody places a bottle they do not own, names another owner, or acts as someone else", async ({
    request,
  }) => {
    const [ann, bob] = await Promise.all([person(request, "Ann"), person(request, "Bob")]);
    const rack = await rackOf(ann, [bob]);
    const [annBottle, annSpare] = await ann.bottles(2);
    const [bobBottle] = await bob.bottles(1);

    // Bob places Ann's bottle: "not found", exactly like a bottle that does not exist
    const stolen = await place(bob, rack, annBottle!, spot(1, 1));
    const missing = await place(bob, rack, "3f0e1c62-58a7-4a39-9d0b-7a4f2a1c9e10", spot(1, 1));
    expect([stolen.status, missing.status]).toEqual([404, 404]);
    expect(stolen.body).toEqual(missing.body);
    expect(await occupancy(rack)).toEqual([]);

    // a body that names an owner, an actor or a household is refused whole
    for (const forged of [
      { ownerId: ann.userId },
      { ownerUserId: ann.userId },
      { owner: { userId: ann.userId } },
      { actorId: ann.userId },
      { userId: ann.userId },
      { householdId: ann.householdId },
      { placedBy: ann.userId },
    ]) {
      const res = await bob.as("post", `/shared-racks/${rack}/bottles`, {
        bottleId: bobBottle,
        to: spot(1, 1),
        ...forged,
      });
      expect(res.status, JSON.stringify(forged)).toBe(422);
    }
    expect(await occupancy(rack)).toEqual([]);

    // placed honestly, the owner is whoever placed it
    const mine = await place(bob, rack, bobBottle!, spot(1, 1));
    expect(mine.status).toBe(201);
    const theirs = await place(ann, rack, annBottle!, spot(1, 2));
    expect((await occupancy(rack)).map((p) => p.owner_user_id)).toEqual([bob.userId, ann.userId]);

    // a move or a taking-out that names an actor or an owner is refused whole; an honest one keeps the owner
    for (const forged of [
      { actorId: ann.userId },
      { ownerId: bob.userId },
      { userId: ann.userId },
    ]) {
      expect(
        (
          await bob.as("post", `/shared-racks/${rack}/bottles/${theirs.body.placementId}/move`, {
            from: spot(1, 2),
            to: spot(3, 3),
            ...forged,
          })
        ).status,
      ).toBe(422);
      expect(
        (
          await bob.as(
            "post",
            `/shared-racks/${rack}/bottles/${theirs.body.placementId}/take-out`,
            {
              from: spot(1, 2),
              ...forged,
            },
          )
        ).status,
      ).toBe(422);
    }
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${theirs.body.placementId}/move`, {
          from: spot(1, 2),
          to: spot(3, 3),
        })
      ).status,
    ).toBe(200);
    expect((await occupancy(rack)).find((p) => p.bottle_id === annBottle)).toMatchObject({
      owner_user_id: ann.userId,
      loc_row: 3,
      loc_col: 3,
    });
    const moved = (await history(rack)).filter((e) => e.event_type === "bottle_moved");
    expect(moved).toEqual([
      { event_type: "bottle_moved", actor_id: bob.userId, owner_id: ann.userId },
    ]);

    // a member cannot make themselves owner of the rack, or remove its owner
    expect(
      (await bob.as("patch", `/shared-racks/${rack}/members/${bob.userId}`, { role: "owner" }))
        .status,
    ).toBe(403);
    expect((await bob.as("delete", `/shared-racks/${rack}/members/${ann.userId}`)).status).toBe(
      403,
    );
    expect((await bob.as("patch", `/shared-racks/${rack}`, { name: "Bob's" })).status).toBe(403);
    expect((await bob.as("delete", `/shared-racks/${rack}`)).status).toBe(403);
    expect((await bob.as("put", `/shared-racks/${rack}/layout`, RACK_5X12)).status).toBe(403);
    expect((await bob.as("get", `/shared-racks/${rack}/invitations`)).status).toBe(403);
    // the same bottle cannot stand in two racks
    const second = await rackOf(ann, []);
    expect((await place(ann, second, annBottle!, spot(1, 1))).status).toBe(409);
    expect((await place(ann, second, annSpare!, spot(1, 1))).status).toBe(201);
  });
});

test.describe("losing access", () => {
  test("a removed member's stale client changes nothing; their bottle stays theirs and they can take its record back", async ({
    request,
  }) => {
    const [ann, bob, cy] = await Promise.all([
      person(request, "Ann"),
      person(request, "Bob"),
      person(request, "Cy"),
    ]);
    const rack = await rackOf(ann, [bob, cy]);
    const [annBottle] = await ann.bottles(1);
    const [cyBottle, cySpare] = await cy.bottles(2, "Cy Chenin");
    const a = await place(ann, rack, annBottle!, spot(1, 1));
    const c = await place(cy, rack, cyBottle!, spot(2, 2));
    // what Cy's screen shows at this moment
    const cyScreen = await shown(cy, rack);
    expect(cyScreen).toHaveLength(2);

    expect((await ann.as("delete", `/shared-racks/${rack}/members/${cy.userId}`)).status).toBe(204);

    const before = { occupancy: await occupancy(rack), history: await history(rack) };
    // every change Cy's stale screen could still send
    for (const [method, path, data] of [
      [
        "post",
        `/shared-racks/${rack}/bottles/${a.body.placementId}/move`,
        { from: spot(1, 1), to: spot(4, 4) },
      ],
      [
        "post",
        `/shared-racks/${rack}/bottles/${c.body.placementId}/move`,
        { from: spot(2, 2), to: spot(4, 4) },
      ],
      [
        "post",
        `/shared-racks/${rack}/bottles/${a.body.placementId}/take-out`,
        { from: spot(1, 1) },
      ],
      [
        "post",
        `/shared-racks/${rack}/bottles/${c.body.placementId}/take-out`,
        { from: spot(2, 2) },
      ],
      ["post", `/shared-racks/${rack}/bottles`, { bottleId: cySpare, to: spot(3, 3) }],
      ["post", `/shared-racks/${rack}/leave`],
      ["get", `/shared-racks/${rack}`],
      ["get", `/shared-racks/${rack}/bottles`],
      ["get", `/shared-racks/${rack}/members`],
      ["get", `/shared-racks/${rack}/events`],
    ] as Array<[Method, string, unknown?]>)
      expect((await cy.as(method, path, data)).status, `${method} ${path}`).toBe(404);
    expect({ occupancy: await occupancy(rack), history: await history(rack) }).toEqual(before);
    expect(
      (await cy.as<{ racks: unknown[] }>("get", "/shared-racks?archived=1")).body.racks,
    ).toEqual([]);

    // the others still see Cy's bottle where it stands, as the bottle of someone who is no longer a member
    const stillThere = (await shown(bob, rack)).find((s) => s.placementId === c.body.placementId);
    expect(stillThere).toMatchObject({
      row: 2,
      col: 2,
      owner: { userId: cy.userId, name: "Cy", isMember: false },
    });
    // it is still Cy's own bottle, in Cy's own cellar
    const [row] = await sql<{ status: string; household_id: string }>(
      "select status, household_id from public.bottles where id = $1",
      [cyBottle],
    );
    expect(row).toEqual({ status: "in_cellar", household_id: cy.householdId });
    // Cy is told it stands in a rack they cannot open (not which, not where), and takes its record back
    const mine = await cy.as<{ bottles: Array<Body> }>("get", "/shared-racks/bottles");
    expect(mine.body.bottles).toEqual([
      expect.objectContaining({
        bottleId: cyBottle,
        hasAccess: false,
        rackId: null,
        rackName: null,
        spot: null,
      }),
    ]);
    expect((await cy.as("delete", `/shared-racks/bottles/${cyBottle}`)).status).toBe(204);
    expect((await cy.as("delete", `/shared-racks/bottles/${cyBottle}`)).status).toBe(409);
    expect((await shown(bob, rack)).map((s) => s.placementId)).toEqual([a.body.placementId]);
    // Cy is no longer in the rack: the rack forgot Cy when Cy was removed, and no later line names Cy either
    // (owner GO 2026-12-06, ADR-010 §15): the history says the bottle was withdrawn by its household, and not whose
    expect((await history(rack)).at(-1)).toEqual({
      event_type: "bottle_withdrawn",
      actor_id: null,
      owner_id: null,
    });
    expect(
      (await history(rack)).filter((e) => e.actor_id === cy.userId || e.owner_id === cy.userId),
    ).toEqual([]);
    const last = (
      await bob.as<{
        events: Array<{ type: string; actor: unknown; owner: unknown; detail: unknown }>;
      }>("get", `/shared-racks/${rack}/events?limit=1`)
    ).body.events[0];
    expect(last).toMatchObject({
      type: "bottle_withdrawn",
      actor: { userId: null, name: null },
      owner: { userId: null, name: null },
      detail: { by: "owners_household" },
    });
  });

  test("leaving: the last owner cannot, a member can, and the owner role moves only explicitly", async ({
    request,
  }) => {
    const [ann, bob] = await Promise.all([person(request, "Ann"), person(request, "Bob")]);
    const rack = await rackOf(ann, [bob]);
    const [annBottle] = await ann.bottles(1);
    await place(ann, rack, annBottle!, spot(1, 1));

    expect((await ann.as("post", `/shared-racks/${rack}/leave`)).status).toBe(409);
    expect(
      (await ann.as("patch", `/shared-racks/${rack}/members/${ann.userId}`, { role: "member" }))
        .status,
    ).toBe(409);
    expect((await ann.as("delete", `/shared-racks/${rack}/members/${ann.userId}`)).status).toBe(
      422,
    );
    // handed over explicitly: now Ann can leave, and her bottle stays hers and stays where it stands
    expect(
      (await ann.as("patch", `/shared-racks/${rack}/members/${bob.userId}`, { role: "owner" }))
        .status,
    ).toBe(200);
    expect((await ann.as("post", `/shared-racks/${rack}/leave`)).status).toBe(204);
    expect((await ann.as("get", `/shared-racks/${rack}`)).status).toBe(404);
    const left = await shown(bob, rack);
    expect(left).toEqual([
      expect.objectContaining({
        row: 1,
        col: 1,
        owner: { userId: ann.userId, name: "Ann", isMember: false },
      }),
    ]);
    const [row] = await sql<{ status: string; household_id: string }>(
      "select status, household_id from public.bottles where id = $1",
      [annBottle],
    );
    expect(row).toEqual({ status: "in_cellar", household_id: ann.householdId });
    expect((await bob.as<{ role: string }>("get", `/shared-racks/${rack}`)).body).toMatchObject({
      role: "owner",
      memberCount: 1,
    });
    // Bob is the last owner now
    expect((await bob.as("post", `/shared-racks/${rack}/leave`)).status).toBe(409);
    // archived: read-only, but the bottle can still come out
    const archived = await bob.as<{ archived: boolean }>("delete", `/shared-racks/${rack}`);
    expect([archived.status, archived.body.archived]).toEqual([200, true]);
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${left[0]!.placementId}/move`, {
          from: spot(1, 1),
          to: spot(2, 2),
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${left[0]!.placementId}/take-out`, {
          from: spot(1, 1),
        })
      ).status,
    ).toBe(200);
    expect((await bob.as<{ racks: unknown[] }>("get", "/shared-racks")).body.racks).toEqual([]);
    expect(
      (await bob.as<{ racks: unknown[] }>("get", "/shared-racks?archived=1")).body.racks,
    ).toHaveLength(1);
    expect(
      (await bob.as<{ archived: boolean }>("post", `/shared-racks/${rack}/restore`)).body.archived,
    ).toBe(false);
  });
});

test.describe("history from one's joining onwards (owner decision 2026-12-06)", () => {
  test("someone who joins later sees nothing from before, by any filter, page or answer; after leaving and coming back, from the latest joining", async ({
    request,
  }) => {
    const [ann, bob, dee, eli] = await Promise.all([
      person(request, "Ann"),
      person(request, "Bob"),
      person(request, "Dee"),
      person(request, "Eli"),
    ]);
    const rack = await rackOf(ann, [bob]);
    const [annBottle] = await ann.bottles(1, "Ann Riesling");
    const [bobBottle] = await bob.bottles(1, "Bob Barolo");
    const a = await place(ann, rack, annBottle!, spot(1, 1));
    const b = await place(bob, rack, bobBottle!, spot(1, 2));
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${a.body.placementId}/move`, {
          from: spot(1, 1),
          to: spot(2, 2),
        })
      ).status,
    ).toBe(200);
    // Bob's bottle is taken out (by the rack's owner) before Dee is in the rack
    expect(
      (
        await ann.as("post", `/shared-racks/${rack}/bottles/${b.body.placementId}/take-out`, {
          from: spot(1, 2),
        })
      ).status,
    ).toBe(200);
    type Event = { id: string; type: string; subject: { userId: string | null } | null };
    const read = async (who: Person, query = "") =>
      (
        await who.as<{ events: Event[]; nextBefore: string | null }>(
          "get",
          `/shared-racks/${rack}/events${query}`,
        )
      ).body;

    const invite = async () => {
      const invited = await ann.as<{ invitationId: string }>(
        "post",
        `/shared-racks/${rack}/invitations`,
        {
          userId: dee.userId,
        },
      );
      expect(invited.status).toBe(201);
      expect(
        (
          await dee.as("post", `/shared-racks/invitations/${invited.body.invitationId}`, {
            accept: true,
          })
        ).status,
      ).toBe(200);
    };
    // before Dee is in the rack, Eli says no to an invitation
    const eliInvitation = (
      await ann.as<{ invitationId: string }>("post", `/shared-racks/${rack}/invitations`, {
        userId: eli.userId,
      })
    ).body.invitationId;
    expect(
      (await eli.as("post", `/shared-racks/invitations/${eliInvitation}`, { accept: false }))
        .status,
    ).toBe(200);
    await invite();
    const first = await read(dee, "?limit=100");
    expect(first.events.map((e) => [e.type, e.subject?.userId])).toEqual([
      ["member_joined", dee.userId],
    ]);
    expect(first.nextBefore).toBeNull();
    const joined = first.events[0]!.id;
    const [{ id: before }] = (await sql<{ id: string }>(
      "select id from private.shared_rack_events where rack_id = $1 and event_type = 'rack_created'",
      [rack],
    )) as [{ id: string }];
    // the rack owner, there from the start, sees it all
    expect((await read(ann, "?limit=100")).events.length).toBeGreaterThanOrEqual(7);
    // no filter, no page, no lookup reaches before her joining
    for (const query of [
      `?owner=${bob.userId}`,
      `?owner=${ann.userId}`,
      `?actor=${ann.userId}`,
      `?actor=${bob.userId}`,
      `?placement=${a.body.placementId}`,
      `?placement=${b.body.placementId}`,
      `?before=${joined}`,
      `?before=${before}`,
      `?before=3f0e1c62-58a7-4a39-9d0b-7a4f2a1c9e10`,
      `?before=${joined}&limit=100`,
    ])
      expect((await read(dee, query)).events, query).toEqual([]);
    // the rack as it stands: Ann's bottle, where and whose; not who put it there, when, or when it was moved (review S-1)
    type Seen = Shown & {
      placedBy: string | null;
      placedAt: string | null;
      movedAt: string | null;
    };
    const standing = async () =>
      (await dee.as<{ bottles: Seen[] }>("get", `/shared-racks/${rack}/bottles`)).body.bottles;
    expect(await standing()).toEqual([
      expect.objectContaining({
        placementId: a.body.placementId,
        row: 2,
        col: 2,
        owner: { userId: ann.userId, name: "Ann", isMember: true },
        placedBy: null,
        placedAt: null,
        movedAt: null,
      }),
    ]);
    // ...nor when the others joined, nor when the rack was made
    const people = await dee.as<{ members: Array<{ isMe: boolean; joinedAt: string | null }> }>(
      "get",
      `/shared-racks/${rack}/members`,
    );
    expect(people.body.members.map((m) => [m.isMe, m.joinedAt === null])).toEqual([
      [false, true],
      [false, true],
      [true, false],
    ]);
    expect(
      (await dee.as<{ createdAt: string | null }>("get", `/shared-racks/${rack}`)).body.createdAt,
    ).toBeNull();
    expect(
      (await ann.as<{ createdAt: string | null }>("get", `/shared-racks/${rack}`)).body.createdAt,
    ).not.toBeNull();
    // ...the list of my racks says the present too: counts, not when it was made
    const listed = await dee.as<{
      racks: Array<{ id: string; createdAt: string | null; memberCount: number }>;
    }>("get", "/shared-racks");
    expect(listed.body.racks.find((r) => r.id === rack)).toMatchObject({
      createdAt: null,
      memberCount: 3,
    });
    // ...and as an owner of the rack, nothing of the invitations answered before her time: not listed, not
    // cancellable (404, as any id), and inviting someone who said no before her time tells her nothing of it
    expect(
      (await ann.as("patch", `/shared-racks/${rack}/members/${dee.userId}`, { role: "owner" }))
        .status,
    ).toBe(200);
    const invitations = await dee.as<{ invitations: Array<{ state: string }> }>(
      "get",
      `/shared-racks/${rack}/invitations`,
    );
    expect(invitations.body.invitations.filter((i) => i.state !== "pending")).toEqual([]);
    expect((await dee.as("delete", `/shared-racks/invitations/${eliInvitation}`)).status).toBe(404);
    // inviting Eli again is answered as any invitation (nothing of the past), and held for Eli's week of quiet
    const held = await dee.as<{ invitationId: string; outcome: string }>(
      "post",
      `/shared-racks/${rack}/invitations`,
      { userId: eli.userId },
    );
    expect([held.status, held.body.outcome]).toEqual([201, "invited"]);
    expect(
      (await eli.as<{ invitations: Array<{ id: string }> }>("get", "/shared-racks/invitations"))
        .body.invitations,
    ).toEqual([]);
    expect(
      (
        await eli.as("post", `/shared-racks/invitations/${held.body.invitationId}`, {
          accept: true,
        })
      ).status,
    ).toBe(404);
    // Ann, who sent the declined one, could know it; she sees that an invitation is open now
    const again = await ann.as<{ outcome: string }>("post", `/shared-racks/${rack}/invitations`, {
      userId: eli.userId,
    });
    expect([again.status, again.body.outcome]).toEqual([201, "already_invited"]);
    expect(
      (await ann.as("patch", `/shared-racks/${rack}/members/${dee.userId}`, { role: "member" }))
        .status,
    ).toBe(200);
    // ...and no answer says that Bob's bottle was ever here: not "gone" (409), but not found, as any id
    expect(
      (
        await dee.as("post", `/shared-racks/${rack}/bottles/${b.body.placementId}/move`, {
          from: spot(1, 2),
          to: spot(3, 3),
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await ann.as("post", `/shared-racks/${rack}/bottles/${b.body.placementId}/move`, {
          from: spot(1, 2),
          to: spot(3, 3),
        })
      ).status,
    ).toBe(409);
    // what happens after she joined, she sees, and Ann's bottle (placed before) can be followed from then on
    expect(
      (
        await ann.as("post", `/shared-racks/${rack}/bottles/${a.body.placementId}/move`, {
          from: spot(2, 2),
          to: spot(3, 3),
        })
      ).status,
    ).toBe(200);
    expect((await read(dee)).events.map((e) => e.type)).toEqual([
      "bottle_moved",
      "member_role_changed",
      "member_role_changed",
      "member_joined",
    ]);
    expect((await read(dee, `?placement=${a.body.placementId}`)).events.map((e) => e.type)).toEqual(
      ["bottle_moved"],
    );
    // the current rack is the rack: the bottle placed before her time is there, with its owner
    expect((await shown(dee, rack)).map((s) => [s.wineName, s.owner.name])).toEqual([
      ["Ann Riesling", "Ann"],
    ]);
    // ...its move after her joining is shown, its placing before is not
    expect(await standing()).toEqual([
      expect.objectContaining({ placedBy: null, placedAt: null, movedAt: expect.any(String) }),
    ]);

    // she leaves; something happens while she is away; she comes back: from her LATEST joining only
    expect((await dee.as("post", `/shared-racks/${rack}/leave`)).status).toBe(204);
    expect(
      (await ann.as("patch", `/shared-racks/${rack}`, { name: `Renamed ${stamp()}` })).status,
    ).toBe(200);
    await invite();
    const back = await read(dee, "?limit=100");
    expect(back.events.map((e) => e.type)).toEqual(["member_joined"]);
    // the window starts again: the move during her first stay is history now
    expect(await standing()).toEqual([
      expect.objectContaining({ placedBy: null, placedAt: null, movedAt: null }),
    ]);
    expect(back.events[0]!.id).not.toBe(joined);
    // a number would have said how many lines there were before: there is none to read (review N-1)
    expect((await dee.as("get", `/shared-racks/${rack}/events?before=1`)).status).toBe(422);
    expect((await read(dee, `?placement=${a.body.placementId}`)).events).toEqual([]);
  });
});

test.describe("no bottle is ever stuck (final hardening B)", () => {
  test("the last manager's account goes, the rack is archived with nobody in it, and the bottle's household takes it home", async ({
    request,
  }) => {
    const [kit, lou] = await Promise.all([person(request, "Kit"), person(request, "Lou")]);
    // Lou is in Kit's household too, an owner of it (so Kit's account can go and the household stays)
    const invite = await kit.as<{ code: string }>(
      "post",
      `/households/${kit.householdId}/invites`,
      {},
    );
    expect(invite.status).toBe(201);
    expect(
      (await lou.as("post", "/households/join", { code: invite.body.code })).status,
    ).toBeLessThan(300);
    await sql(
      "update public.household_members set role = 'owner' where household_id = $1 and user_id = $2",
      [kit.householdId, lou.userId],
    );
    const rack = await rackOf(kit, []);
    const [bottle] = await kit.bottles(1, "Kit Gamay");
    expect((await place(kit, rack, bottle!, spot(1, 1))).status).toBe(201);
    await sql("delete from auth.users where id = $1", [kit.userId]);
    expect(
      await sql<{ archived: boolean; members: number }>(
        `select archived_at is not null as archived,
                (select count(*)::int from private.shared_rack_members m where m.rack_id = r.id and m.status = 'active') as members
           from private.shared_racks r where r.id = $1`,
        [rack],
      ),
    ).toEqual([{ archived: true, members: 0 }]);
    // Lou, never in the rack: told the bottle stands in a rack he cannot open, and takes it home
    const mine = await lou.as<{
      bottles: Array<{ bottleId: string; hasAccess: boolean; rackId: string | null }>;
    }>("get", "/shared-racks/bottles");
    expect(mine.body.bottles).toEqual([
      expect.objectContaining({ bottleId: bottle, hasAccess: false, rackId: null }),
    ]);
    expect((await lou.as("get", `/shared-racks/${rack}`)).status).toBe(404);
    expect((await lou.as("delete", `/shared-racks/bottles/${bottle}`)).status).toBe(204);
    expect(await occupancy(rack)).toEqual([]);
    const [row] = await sql<{ status: string; household_id: string }>(
      "select status, household_id from public.bottles where id = $1",
      [bottle],
    );
    expect(row).toEqual({ status: "in_cellar", household_id: kit.householdId });
    expect((await history(rack)).at(-1)).toEqual({
      event_type: "bottle_withdrawn",
      actor_id: null,
      owner_id: null,
    });
  });
});

test.describe("my own export (final hardening C1)", () => {
  test("version 2 carries my shared-rack data where Shared Racks is open for me, nothing of anyone else; elsewhere nothing changes", async ({
    request,
  }) => {
    const [ann, bob] = await Promise.all([person(request, "Ann"), person(request, "Bob")]);
    const rack = await rackOf(ann, [bob], `Export rack ${stamp()}`);
    const [annBottle] = await ann.bottles(1, "Ann Riesling");
    const [bobBottle] = await bob.bottles(1, "Bob Barolo");
    const a = await place(ann, rack, annBottle!, spot(1, 1));
    expect((await place(bob, rack, bobBottle!, spot(1, 2))).status).toBe(201);
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${a.body.placementId}/move`, {
          from: spot(1, 1),
          to: spot(2, 2),
        })
      ).status,
    ).toBe(200);
    type Export = {
      version: number;
      sharedRacks?: {
        memberships: Array<{ rackId: string; rack: string; role: string; status: string }>;
        bottles: Array<{ wine: string; rack: string | null; spot: unknown }>;
        history: Array<{
          rackId: string;
          type: string;
          asActor: boolean;
          asOwner: boolean;
          asSubject: boolean;
        }>;
      };
    };
    // Bob takes his own bottle out, leaves, and is asked back. Leaving made the rack forget him (owner GO 2026-12-06,
    // ADR-010 §15; the notice says to export first): his export holds the lines of his second stay only
    const bobs = (await shown(bob, rack)).find((s) => s.mine)!;
    expect(
      (
        await bob.as("post", `/shared-racks/${rack}/bottles/${bobs.placementId}/take-out`, {
          from: spot(1, 2),
        })
      ).status,
    ).toBe(200);
    expect((await bob.as("post", `/shared-racks/${rack}/leave`)).status).toBe(204);
    const back = await ann.as<{ invitationId: string }>(
      "post",
      `/shared-racks/${rack}/invitations`,
      {
        userId: bob.userId,
      },
    );
    expect(
      (
        await bob.as("post", `/shared-racks/invitations/${back.body.invitationId}`, {
          accept: true,
        })
      ).status,
    ).toBe(200);
    expect((await place(bob, rack, bobBottle!, spot(1, 2))).status).toBe(201);
    const exported = await bob.as<Export>("get", "/export?version=2");
    expect(exported.status).toBe(200);
    const mine = exported.body.sharedRacks!;
    expect(mine.memberships).toEqual([
      expect.objectContaining({ rackId: rack, role: "member", status: "active" }),
    ]);
    expect(mine.bottles).toEqual([
      expect.objectContaining({ wine: "Bob Barolo", spot: { shelf: 1, position: 2, index: 1 } }),
    ]);
    // every line about him that still names him (the second stay), oldest first; the first stay names him nowhere
    expect(mine.history.map((e) => e.type)).toEqual(["member_joined", "bottle_placed"]);
    expect(mine.history.length).toBe(
      (
        await sql<{ n: number }>(
          "select count(*)::int as n from private.shared_rack_events where $1::uuid in (actor_id, owner_id, subject_id)",
          [bob.userId],
        )
      )[0]!.n,
    );
    expect(mine.history.every((e) => e.asActor || e.asOwner || e.asSubject)).toBe(true);
    // nothing of anyone else: not Ann's id, household, address or name (the wine Bob moved is a label, and stays)
    for (const secret of [ann.userId, ann.householdId, ann.email, `"Ann"`])
      expect(JSON.stringify(mine), secret).not.toContain(secret);
    // version 1 is as it was
    expect((await bob.as<Export>("get", "/export")).body).not.toHaveProperty("sharedRacks");
    // the history is streamed page by page, without a limit of lines; one such export at a time per person (owner
    // decision 2026-12-07, ADR-010 §15.5): two at once from Ann, one is answered and the other refused, plainly
    const twice = await Promise.all([
      ann.as("get", "/export?version=2"),
      ann.as("get", "/export?version=2"),
    ]);
    expect(twice.map((r) => r.status).sort()).toEqual([200, 429]);
    // where Shared Racks is closed (the production build), version 2 has no such section at all
    const closed = await bob.on<Export>(PRODUCTION_BUILD, "get", "/export?version=2");
    expect(closed.status).toBe(200);
    expect(closed.body).not.toHaveProperty("sharedRacks");
  });
});

test.describe("invitations", () => {
  test("declined, expired, cancelled and answered twice", async ({ request }) => {
    const [ann, bob, cy, dee] = await Promise.all([
      person(request, "Ann"),
      person(request, "Bob"),
      person(request, "Cy"),
      person(request, "Dee"),
    ]);
    const rack = await rackOf(ann, []);
    const invite = async (who: Person) => {
      const res = await ann.as<{ invitationId: string; outcome: string }>(
        "post",
        `/shared-racks/${rack}/invitations`,
        {
          userId: who.userId,
        },
      );
      expect(res.status).toBe(201);
      return res.body.invitationId;
    };
    const answer = (who: Person, invitation: string, accept: boolean) =>
      who.as("post", `/shared-racks/invitations/${invitation}`, { accept });

    // nobody invites themselves or nobody; inviting twice is the same invitation
    expect(
      (await ann.as("post", `/shared-racks/${rack}/invitations`, { userId: ann.userId })).status,
    ).toBe(422);
    expect(
      (
        await ann.as("post", `/shared-racks/${rack}/invitations`, {
          userId: "3f0e1c62-58a7-4a39-9d0b-7a4f2a1c9e10",
        })
      ).status,
    ).toBe(404);
    const toBob = await invite(bob);
    expect(await invite(bob)).toBe(toBob);

    // what Bob sees before accepting: the rack's name and who asked; nothing of the rack itself
    const waiting = await bob.as<{ invitations: Array<Body> }>("get", "/shared-racks/invitations");
    expect(waiting.body.invitations).toEqual([
      expect.objectContaining({ id: toBob, rackId: rack, invitedBy: "Ann" }),
    ]);
    expect((await bob.as("get", `/shared-racks/${rack}`)).status).toBe(404);
    expect((await bob.as("get", `/shared-racks/${rack}/bottles`)).status).toBe(404);

    // accepted, and accepted again: the same answer, one membership
    expect((await answer(bob, toBob, true)).body).toEqual({ outcome: "accepted", rackId: rack });
    expect((await answer(bob, toBob, true)).body).toEqual({ outcome: "accepted", rackId: rack });
    expect((await answer(bob, toBob, false)).status).toBe(409);
    expect((await history(rack)).filter((e) => e.event_type === "member_joined")).toHaveLength(1);
    expect(
      (await ann.as("post", `/shared-racks/${rack}/invitations`, { userId: bob.userId })).status,
    ).toBe(409);

    // declined: final, and not asked again straight away
    const toCy = await invite(cy);
    expect((await answer(cy, toCy, false)).body).toEqual({ outcome: "declined", rackId: null });
    expect((await answer(cy, toCy, true)).status).toBe(409);
    expect((await cy.as("get", `/shared-racks/${rack}`)).status).toBe(404);
    expect(
      (await ann.as("post", `/shared-racks/${rack}/invitations`, { userId: cy.userId })).status,
    ).toBe(409);

    // expired: no longer shown, cannot be accepted; the owner sees it as expired and can invite again
    const toDee = await invite(dee);
    await sql(
      "update private.shared_rack_invitations set created_at = now() - interval '15 days', expires_at = now() - interval '1 day' where id = $1",
      [toDee],
    );
    expect(
      (await dee.as<{ invitations: unknown[] }>("get", "/shared-racks/invitations")).body
        .invitations,
    ).toEqual([]);
    expect((await answer(dee, toDee, true)).status).toBe(409);
    expect((await dee.as("get", `/shared-racks/${rack}`)).status).toBe(404);
    const listed = await ann.as<{
      invitations: Array<{ id: string; state: string; displayName: string }>;
    }>("get", `/shared-racks/${rack}/invitations`);
    expect(listed.body.invitations.map((i) => [i.displayName, i.state]).sort()).toEqual([
      ["Bob", "accepted"],
      ["Cy", "declined"],
      ["Dee", "expired"],
    ]);
    const again = await invite(dee);
    expect(again).not.toBe(toDee);

    // cancelled by the owner: cannot be accepted
    expect((await ann.as("delete", `/shared-racks/invitations/${again}`)).status).toBe(204);
    expect((await ann.as("delete", `/shared-racks/invitations/${again}`)).status).toBe(409);
    expect((await answer(dee, again, true)).status).toBe(409);
    expect(
      (await ann.as<{ memberCount: number }>("get", `/shared-racks/${rack}`)).body.memberCount,
    ).toBe(2);

    // a removed member does not get back in with the invitation they once accepted: the departure deleted it
    // (an accepted invitation would otherwise keep who invited whom, ADR-010 §15.2)
    expect((await ann.as("delete", `/shared-racks/${rack}/members/${bob.userId}`)).status).toBe(
      204,
    );
    const replay = await answer(bob, toBob, true);
    expect(replay.status).toBe(404);
    expect(replay.body).toMatchObject({ error: { code: "NOT_FOUND" } });
    expect((await bob.as("get", `/shared-racks/${rack}`)).status).toBe(404);
  });
});

test.describe("the rack itself", () => {
  test("layout: from the catalogue only, never from under a bottle, and of two saves from one version one wins", async ({
    request,
  }) => {
    const ann = await person(request, "Ann");
    const rack = await rackOf(ann, []);
    const [bottle] = await ann.bottles(1);
    await place(ann, rack, bottle!, spot(5, 12));
    const layout = (rows: number, cols: number, extra: Body = {}) => ({
      structure: { ...RACK_5X12.structure, rows, cols, ...extra },
      appearance: RACK_5X12.appearance,
    });
    const put = (body: unknown, revision?: string) =>
      ann.as<{ revision: string; rows: number; error?: Body }>(
        "put",
        `/shared-racks/${rack}/layout`,
        body,
        revision ? { "if-match": `"${revision}"` } : {},
      );

    expect((await put(layout(4, 12))).status).toBe(409); // the bottle on shelf 5 would lose its spot
    expect((await put(layout(5, 11))).status).toBe(409);
    expect((await put(layout(5, 12, { cellCapacity: 2 }))).status).toBe(422); // not a size of this template
    expect((await put(layout(5, 12, { template: "rack_from_the_future" }))).status).toBe(422);
    expect(
      (
        await put(
          layout(5, 12, { zones: [{ fromRow: 1, toRow: 5, purpose: "storage", targetTempC: 12 }] }),
        )
      ).status,
    ).toBe(422);
    expect((await put({ ...layout(5, 12), kind: "fridge" })).status).toBe(422);

    const { revision } = (await ann.as<{ revision: string }>("get", `/shared-racks/${rack}`)).body;
    // two saves from the same version, at the same moment: exactly one is applied
    const [x, y] = await Promise.all([put(layout(6, 12), revision), put(layout(7, 12), revision)]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    const won = x.status === 200 ? x : y;
    const after = (await ann.as<{ revision: string; rows: number }>("get", `/shared-racks/${rack}`))
      .body;
    expect(after.rows).toBe(won.body.rows);
    expect(after.revision).not.toBe(revision);
    expect((await put(layout(8, 12), revision)).status).toBe(409);
    expect((await put(layout(8, 12), "not-a-version")).status).toBe(409);
    expect((await put(layout(8, 12), after.revision)).status).toBe(200);
    expect(
      (
        await ann.as<{ name: string }>("patch", `/shared-racks/${rack}`, {
          name: "  Renamed rack ",
        })
      ).body.name,
    ).toBe("Renamed rack");
    expect((await ann.as("patch", `/shared-racks/${rack}`, { name: "" })).status).toBe(422);
    expect(
      (await ann.as("patch", `/shared-racks/${rack}`, { name: "x", role: "owner" })).status,
    ).toBe(422);
  });

  test("a bottle moves from a private place into the rack in one step, and back home by the cellar's own API", async ({
    request,
  }) => {
    const ann = await person(request, "Ann");
    const rack = await rackOf(ann, []);
    const home = await ann.as<{ id: string }>("post", "/storage", {
      label: "Home rack",
      kind: "rack",
      rows: 2,
      cols: 2,
    });
    const [bottle] = await ann.bottles(1, "Ann Riesling", home.body.id);
    const at = async () =>
      (
        await sql<{ location_id: string | null; status: string }>(
          "select location_id, status from public.bottles where id = $1",
          [bottle],
        )
      )[0];
    expect((await at())!.location_id).toBe(home.body.id);
    expect((await place(ann, rack, bottle!, spot(1, 1))).status).toBe(201);
    // never both: in the rack, so no longer in the private place
    expect(await at()).toEqual({ location_id: null, status: "in_cellar" });
    // put back in the private place with the cellar's own API: it leaves the rack, as "relocated", never as consumed
    const back = await ann.as("patch", `/bottles/${bottle}`, {
      action: "move",
      to: { locationId: home.body.id, row: 2, col: 2 },
    });
    expect(back.status).toBe(200);
    expect(await at()).toEqual({ location_id: home.body.id, status: "in_cellar" });
    expect(await occupancy(rack)).toEqual([]);
    expect((await history(rack)).map((e) => e.event_type)).toEqual([
      "rack_created",
      "bottle_placed",
      "bottle_relocated",
    ]);
  });
});
