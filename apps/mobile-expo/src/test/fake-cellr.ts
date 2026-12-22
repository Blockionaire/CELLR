import type {
  AddBottlesResult,
  CellarView,
  Me,
  RackUnit,
  RackView,
  ScanResult,
  WineSummary,
} from "@cellr/domain";
import type { Fetch } from "../api/client";
import { jsonResponse } from "./fakes";
import { parseMultipart, partBytes } from "./parse-multipart";

/**
 * A STAND-IN FOR CELLR'S /api/v1, in memory, for the routes this client calls. It keeps the server's rules that the
 * client's correctness depends on, and nothing else:
 *
 * - every route needs `Authorization: Bearer` with a token it knows, else 401 (`authed`);
 * - `POST /bottles` adds once per `idempotencyKey`: the same key answers the first add again with `replayed`, and
 *   `replayedDifferent` when the repeat asked for something else (server/cellar/service.ts, `add_bottles_once`);
 * - `POST /wines` answers the existing wine when the household already has it;
 * - `PATCH /bottles/:id { action: "move" }` answers a bottle already on that spot as it is, and 409 for a spot
 *   another bottle holds; `to` with no place takes it off its spot;
 * - the places (`/storage`): a name is unique in a household (409); only an empty place is deleted (409), and only by
 *   the household's owner (403); a place that is not there is 404;
 * - the households (WP8): `GET /me` lists every household the person is in and the active one; `PUT
 *   /households/active` makes one of them active; `DELETE /me { email }` wants the account's own address (422), is
 *   refused while the person is the only owner of a household others are still in (409, the server's sentence), and
 *   otherwise deletes the households only they were in, leaves the others and ends every session of theirs
 *   (server/account/service.ts); `DELETE /households/:id` is the owner's (403).
 *
 * So the tests prove what the CLIENT does (one key per add, kept across retries; the right routes; the bearer). That
 * the real server keeps these rules is proven by its own tests (server/cellar/service.test.ts,
 * supabase/tests/99_scan_sessions.test.sql).
 */

export interface FakeBottle {
  id: string;
  wineId: string;
  year: number | null;
  imageId: string | null;
  locationId: string | null;
  row: number | null;
  col: number | null;
}

export interface FakeHousehold {
  id: string;
  name: string;
  wines: WineSummary[];
  bottles: FakeBottle[];
  units: Omit<RackUnit, "bottles" | "used" | "free" | "capacity">[];
  /** idempotencyKey → the request it came with and the first answer. */
  adds: Map<string, { request: string; answer: AddBottlesResult }>;
  /** What the next photo is read as. */
  scan: (imageId: string) => Omit<ScanResult, "image">;
}

export interface SentRequest {
  method: string;
  path: string;
  authorization: string | null;
  body: unknown;
}

/** An upload as the server read it: the declared length and the parts, parsed by the platform's own parser. */
export interface ReceivedUpload {
  contentLength: string | null;
  byteLength: number;
  fields: Map<string, string>;
  files: Map<string, { filename: string; type: string; bytes: Uint8Array }>;
}

async function readUpload(
  body: Uint8Array,
  headers: Record<string, string>,
): Promise<ReceivedUpload> {
  const form = await parseMultipart(body, headers["content-type"] ?? "");
  const upload: ReceivedUpload = {
    contentLength: headers["content-length"] ?? null,
    byteLength: body.byteLength,
    fields: new Map(),
    files: new Map(),
  };
  for (const [name, value] of form.entries()) {
    if (typeof value === "string") upload.fields.set(name, value);
    else
      upload.files.set(name, {
        filename: value.name,
        type: value.type,
        bytes: await partBytes(value),
      });
  }
  return upload;
}

export function fakeCellr() {
  const households = new Map<string, FakeHousehold>();
  /** access token → user id */
  const tokens = new Map<string, string>();
  const members = new Map<string, string>(); // user id → the active household's id
  const memberships = new Map<string, Set<string>>(); // user id → every household they are in
  const roles = new Map<string, "owner" | "member">(); // "user" or "user@household" → role (owner unless set)
  const emails = new Map<string, string>(); // user id → e-mail address
  const deletedUsers = new Set<string>();
  const requests: SentRequest[] = [];
  let next = 1;
  const id = (prefix: string) => `${prefix}-${next++}`;

  const household = (name: string, wines: WineSummary[] = []): FakeHousehold => {
    const h: FakeHousehold = {
      id: id("house"),
      name,
      wines,
      bottles: [],
      units: [],
      adds: new Map(),
      scan: () => ({
        outcome: "unread",
        facts: null,
        matches: [],
        reason: "ai-off",
        labelCorners: null,
      }),
    };
    households.set(h.id, h);
    return h;
  };

  const wineOf = (h: FakeHousehold, wineId: string) => h.wines.find((w) => w.id === wineId)!;

  const cellar = (h: FakeHousehold): CellarView => {
    type Item = CellarView["items"][number];
    const items = new Map<string, Item>();
    for (const b of h.bottles) {
      const wine = wineOf(h, b.wineId);
      const key = `${b.wineId}:${b.year}`;
      const item: Item =
        items.get(key) ??
        ({
          vintageId: `vintage-${key}`,
          wineId: wine.id,
          producer: wine.producer,
          wineName: wine.name,
          type: wine.type,
          year: b.year,
          region: wine.region,
          countryCode: wine.countryCode,
          count: 0,
          places: [],
          unplaced: 0,
          image: null,
          favorite: false,
          rating: null,
        } as unknown as Item);
      item.count += 1;
      if (b.locationId === null) item.unplaced += 1;
      else {
        const label = h.units.find((u) => u.id === b.locationId)!.label;
        if (!item.places.includes(label)) item.places.push(label);
      }
      items.set(key, item);
    }
    return { items: [...items.values()], bottleCount: h.bottles.length };
  };

  const racks = (h: FakeHousehold): RackView => ({
    units: h.units.map((u) => {
      const bottles = h.bottles
        .filter((b) => b.locationId === u.id)
        .map((b) => {
          const wine = wineOf(h, b.wineId);
          return {
            bottleId: b.id,
            vintageId: `vintage-${b.wineId}:${b.year}`,
            producer: wine.producer,
            wineName: wine.name,
            type: wine.type,
            year: b.year,
            region: wine.region,
            countryCode: wine.countryCode,
            row: b.row,
            col: b.col,
            image: null,
          };
        });
      const capacity = u.rows * u.cols;
      return { ...u, bottles, capacity, used: bottles.length, free: capacity - bottles.length };
    }),
    unplaced: [],
  });

  const error = (status: number, code: string, message = "") =>
    jsonResponse(status, { error: { code, message, retryable: status >= 500 } });

  const roleIn = (userId: string, householdId: string) =>
    roles.get(`${userId}@${householdId}`) ?? roles.get(userId) ?? "owner";
  const people = (householdId: string) =>
    [...memberships].filter(([, set]) => set.has(householdId)).map(([user]) => user);
  const meOf = (userId: string): Me => {
    const mine = [...(memberships.get(userId) ?? [])].filter((id) => households.has(id));
    const active = members.get(userId);
    return {
      userId,
      email: emails.get(userId) ?? null,
      displayName: null,
      avatarUrl: null,
      locale: "en",
      activeHouseholdId: active && mine.includes(active) ? active : null,
      households: mine.map((id) => ({
        id,
        name: households.get(id)!.name,
        currency: "EUR",
        role: roleIn(userId, id),
        memberCount: people(id).length,
      })),
    };
  };

  /** The person's own routes, which need no active household. Null: not one of them. */
  function personal(userId: string, method: string, path: string, body: unknown): Response | null {
    if (method === "GET" && path === "/me") return jsonResponse(200, meOf(userId));
    if (method === "PUT" && path === "/households/active") {
      const { householdId } = body as { householdId: string };
      if (!memberships.get(userId)?.has(householdId)) return error(404, "NOT_FOUND");
      members.set(userId, householdId);
      return jsonResponse(200, meOf(userId));
    }
    const one = /^\/households\/([^/]+)$/.exec(path);
    if (method === "GET" && one) {
      const id = decodeURIComponent(one[1]!);
      const summary = meOf(userId).households.find((x) => x.id === id);
      if (!summary) return error(404, "NOT_FOUND");
      return jsonResponse(200, {
        ...summary,
        members: people(id).map((user) => ({
          userId: user,
          displayName: null,
          avatarUrl: null,
          role: roleIn(user, id),
          joinedAt: "2026-01-01T00:00:00Z",
          isYou: user === userId,
        })),
      });
    }
    if (method === "DELETE" && one) {
      const id = decodeURIComponent(one[1]!);
      if (!memberships.get(userId)?.has(id)) return error(404, "NOT_FOUND");
      if (roleIn(userId, id) !== "owner")
        return error(403, "FORBIDDEN", "Only the household's owner can do that.");
      households.delete(id);
      for (const set of memberships.values()) set.delete(id);
      return new Response(null, { status: 204 });
    }
    if (method === "DELETE" && path === "/me") {
      const { email } = body as { email: string };
      const own = emails.get(userId);
      if (!own || email.trim().toLowerCase() !== own.toLowerCase())
        return error(422, "VALIDATION", "Type your email address exactly to confirm.");
      const mine = [...(memberships.get(userId) ?? [])];
      const stuck = mine.filter((id) => {
        const others = people(id).filter((user) => user !== userId);
        const owners = people(id).filter((user) => roleIn(user, id) === "owner");
        return others.length > 0 && roleIn(userId, id) === "owner" && owners.length === 1;
      });
      if (stuck.length > 0)
        return error(
          409,
          "CONFLICT",
          `You are the only owner of ${stuck.map((id) => households.get(id)!.name).join(", ")}, which still has other people in it. Remove them or delete the household first.`,
        );
      for (const id of mine) if (people(id).length === 1) households.delete(id);
      memberships.delete(userId);
      members.delete(userId);
      for (const [token, owner] of [...tokens]) if (owner === userId) tokens.delete(token);
      deletedUsers.add(userId);
      return new Response(null, { status: 204 });
    }
    return null;
  }

  function route(h: FakeHousehold, userId: string, method: string, path: string, body: unknown) {
    if (method === "GET" && path === "/cellar") return jsonResponse(200, cellar(h));
    if (method === "GET" && path === "/racks") return jsonResponse(200, racks(h));

    const placeView = (u: FakeHousehold["units"][number]) => {
      const used = h.bottles.filter((b) => b.locationId === u.id).length;
      const capacity = u.rows * u.cols;
      return { ...u, capacity, used, free: capacity - used };
    };
    const nameTaken = (label: string, except?: string) =>
      h.units.some((u) => u.label === label && u.id !== except);
    if (method === "POST" && path === "/storage") {
      const input = body as { label: string; kind: RackUnit["kind"]; rows: number; cols: number };
      const label = input.label.trim();
      if (nameTaken(label))
        return error(409, "CONFLICT", "You already have a place with that name.");
      const unit = { id: id("place"), label, kind: input.kind, rows: input.rows, cols: input.cols };
      h.units.push(unit);
      return jsonResponse(201, placeView(unit));
    }
    const place = /^\/storage\/([^/]+)$/.exec(path);
    if (place) {
      const unit = h.units.find((u) => u.id === decodeURIComponent(place[1]!));
      if (!unit) return error(404, "NOT_FOUND", "We couldn't find that place.");
      if (method === "PATCH") {
        const label = (body as { label: string }).label.trim();
        if (nameTaken(label, unit.id))
          return error(409, "CONFLICT", "You already have a place with that name.");
        unit.label = label;
        return jsonResponse(200, placeView(unit));
      }
      if (method === "DELETE") {
        if (placeView(unit).used > 0)
          return error(409, "CONFLICT", "There are still bottles in it. Move them out first.");
        if ((roles.get(userId) ?? "owner") !== "owner")
          return error(403, "FORBIDDEN", "Only the household's owner can delete a place.");
        h.units.splice(h.units.indexOf(unit), 1);
        return new Response(null, { status: 204 });
      }
    }

    if (method === "POST" && path === "/scans") {
      // readForm: the size must be declared, and be the body's; then a photo must be there.
      const upload = body as ReceivedUpload | undefined;
      if (!upload?.files || upload.contentLength !== String(upload.byteLength))
        return error(400, "VALIDATION");
      if (!upload.files.get("photo")?.bytes.byteLength) return error(400, "VALIDATION");
      const imageId = id("image");
      const answer: ScanResult = {
        image: { id: imageId, blurColor: null, width: 1600, height: 1200 },
        ...h.scan(imageId),
      };
      return jsonResponse(200, answer);
    }

    if (method === "POST" && path === "/wines") {
      const input = body as Pick<WineSummary, "producer" | "name" | "type">;
      const existing = h.wines.find((w) => w.producer === input.producer && w.name === input.name);
      if (existing) return jsonResponse(201, existing);
      const wine: WineSummary = {
        id: id("wine"),
        producer: input.producer,
        name: input.name,
        type: input.type,
        countryCode: null,
        region: null,
      };
      h.wines.push(wine);
      return jsonResponse(201, wine);
    }

    if (method === "POST" && path === "/bottles") {
      const input = body as {
        wineId: string;
        year: number | null;
        quantity: number;
        imageId?: string;
        idempotencyKey?: string;
      };
      const { idempotencyKey, ...request } = input;
      const asked = JSON.stringify(request);
      const prior = idempotencyKey ? h.adds.get(idempotencyKey) : undefined;
      if (prior)
        return jsonResponse(201, {
          ...prior.answer,
          replayed: true,
          ...(prior.request !== asked ? { replayedDifferent: true } : {}),
        });
      if (!h.wines.some((w) => w.id === input.wineId)) return error(404, "NOT_FOUND");
      const ids: string[] = [];
      for (let i = 0; i < input.quantity; i += 1) {
        const bottle: FakeBottle = {
          id: id("bottle"),
          wineId: input.wineId,
          year: input.year,
          imageId: input.imageId ?? null,
          locationId: null,
          row: null,
          col: null,
        };
        h.bottles.push(bottle);
        ids.push(bottle.id);
      }
      const answer: AddBottlesResult = {
        wine: wineOf(h, input.wineId),
        vintageId: `vintage-${input.wineId}:${input.year}`,
        year: input.year,
        bottleIds: ids,
        placed: 0,
        unplaced: ids.length,
        placeLabel: null,
      };
      if (idempotencyKey) h.adds.set(idempotencyKey, { request: asked, answer });
      return jsonResponse(201, answer);
    }

    const move = /^\/bottles\/([^/]+)$/.exec(path);
    if (method === "PATCH" && move) {
      const bottle = h.bottles.find((b) => b.id === decodeURIComponent(move[1]!));
      if (!bottle) return error(404, "NOT_FOUND");
      const { to } = body as {
        to: { locationId: string | null; row: number | null; col: number | null };
      };
      const previous = { locationId: bottle.locationId, row: bottle.row, col: bottle.col };
      const view = () => ({ bottle: { ...bottle, status: "in_cellar" }, previous });
      if (bottle.locationId === to.locationId && bottle.row === to.row && bottle.col === to.col)
        return jsonResponse(200, view());
      if (to.locationId === null) {
        Object.assign(bottle, { locationId: null, row: null, col: null });
        return jsonResponse(200, view());
      }
      if (!h.units.some((u) => u.id === to.locationId)) return error(404, "NOT_FOUND");
      const taken = h.bottles.some(
        (b) => b.locationId === to.locationId && b.row === to.row && b.col === to.col,
      );
      if (taken) return error(409, "CONFLICT", "That spot was just taken. Pick another.");
      Object.assign(bottle, to);
      return jsonResponse(200, view());
    }

    return error(404, "NOT_FOUND");
  }

  const fetch: Fetch = async (input, init) => {
    const url = new URL(input);
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = init.method ?? "GET";
    const headers = (init.headers ?? {}) as Record<string, string>;
    const authorization = headers.authorization ?? null;
    const body =
      typeof init.body === "string" && headers["content-type"] === "application/json"
        ? (JSON.parse(init.body) as unknown)
        : init.body instanceof Uint8Array &&
            headers["content-type"]?.startsWith("multipart/form-data")
          ? await readUpload(init.body, headers)
          : init.body;
    requests.push({ method, path, authorization, body });

    const token = /^Bearer (.+)$/.exec(authorization ?? "")?.[1];
    const userId = token ? tokens.get(token) : undefined;
    if (!userId) return error(401, "UNAUTHENTICATED");
    const own = personal(userId, method, path, body);
    if (own) return own;
    const h = households.get(members.get(userId) ?? "");
    if (!h) return error(403, "FORBIDDEN", "Create or join a household first.");
    return route(h, userId, method, path, body);
  };

  return {
    fetch,
    requests,
    household,
    /** Puts a person in a household, which becomes their active one, signed in with these access tokens. */
    member(userId: string, h: FakeHousehold, ...accessTokens: string[]) {
      members.set(userId, h.id);
      if (!memberships.has(userId)) memberships.set(userId, new Set());
      memberships.get(userId)!.add(h.id);
      for (const t of accessTokens) tokens.set(t, userId);
    },
    /** Puts a person in one more household, without making it their active one. */
    join(userId: string, h: FakeHousehold, role: "owner" | "member" = "owner") {
      if (!memberships.has(userId)) memberships.set(userId, new Set());
      memberships.get(userId)!.add(h.id);
      roles.set(`${userId}@${h.id}`, role);
    },
    /** The person's role in their households (or in one): an owner unless set otherwise. */
    role(userId: string, role: "owner" | "member", h?: FakeHousehold) {
      roles.set(h ? `${userId}@${h.id}` : userId, role);
    },
    /** The person's e-mail address, which `DELETE /me` asks for. */
    email(userId: string, address: string) {
      emails.set(userId, address);
    },
    /** Whether `DELETE /me` deleted this person. */
    deleted: (userId: string) => deletedUsers.has(userId),
    /** Whether the household still exists. */
    exists: (h: FakeHousehold) => households.has(h.id),
    /** The access token is no longer accepted (expired, or its session ended). */
    revoke(accessToken: string) {
      tokens.delete(accessToken);
    },
    /** Every bottle write the server received, with the key it carried. */
    adds: () =>
      requests
        .filter((r) => r.method === "POST" && r.path === "/bottles")
        .map((r) => (r.body as { idempotencyKey?: string }).idempotencyKey),
  };
}

export type FakeCellr = ReturnType<typeof fakeCellr>;
