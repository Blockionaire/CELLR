import {
  slotsFor,
  type AddBottlesResult,
  type CatalogSearchHit,
  type CatalogSearchResponse,
  type CellarView,
  type Me,
  type RackUnit,
  type RackView,
  type ScanResult,
  type WineSummary,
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
 * - `POST /bottles` with a place: the first bottle on the spot asked for and the others on the next free ones
 *   (`slotsFor`, the server's own rule), 409 when that spot is taken, never another spot instead;
 * - `GET /catalog/search`: the household's wines and its `catalog` records whose producer and name hold the query,
 *   or what `search` answers (a 429, `available: false`);
 * - the places (`/storage`): a name is unique in a household (409); only an empty place is deleted (409), and only by
 *   the household's owner (403); a place that is not there is 404.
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
  priceCents?: number | null;
  purchasedAt?: string | null;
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
  /** Records of external sources the search finds besides the household's wines. */
  catalog: CatalogSearchHit[];
  /** Answers a search instead of the default (a refusal, `available: false`); undefined: the default. */
  search?: (query: string) => Response | CatalogSearchResponse | undefined;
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
  const members = new Map<string, string>(); // user id → household id
  const roles = new Map<string, "owner" | "member">(); // user id → role in that household (owner unless set)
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
      catalog: [],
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

  const error = (status: number, code: string, message = "", extra: Record<string, unknown> = {}) =>
    jsonResponse(status, { error: { code, message, retryable: status >= 500, ...extra } });

  const searchOf = (h: FakeHousehold, q: string): CatalogSearchResponse => {
    const query = q.trim().toLowerCase();
    const holds = (x: { producer: string; name: string }) =>
      `${x.producer} ${x.name}`.toLowerCase().includes(query);
    const wines = h.wines.filter(holds).map(
      (w) =>
        ({
          kind: "wine",
          wineId: w.id,
          recordId: null,
          producer: w.producer,
          name: w.name,
          matchedAlias: null,
          type: w.type,
          countryCode: w.countryCode,
          region: w.region,
          source: "household",
          verified: false,
          match: "prefix",
          bottles: h.bottles.filter((b) => b.wineId === w.id).length,
        }) as unknown as CatalogSearchHit,
    );
    return { query, results: [...wines, ...h.catalog.filter(holds)], available: true };
  };

  function route(
    h: FakeHousehold,
    userId: string,
    method: string,
    path: string,
    body: unknown,
    query: URLSearchParams = new URLSearchParams(),
  ) {
    if (method === "GET" && path === "/me") {
      const me: Me = {
        userId,
        email: null,
        displayName: null,
        avatarUrl: null,
        locale: "en",
        activeHouseholdId: h.id,
        households: [
          {
            id: h.id,
            name: h.name,
            role: roles.get(userId) ?? "owner",
          } as Me["households"][number],
        ],
      };
      return jsonResponse(200, me);
    }
    if (method === "GET" && path === "/cellar") return jsonResponse(200, cellar(h));
    if (method === "GET" && path === "/racks") return jsonResponse(200, racks(h));
    if (method === "GET" && path === "/wines") return jsonResponse(200, h.wines);
    if (method === "GET" && path === "/catalog/search") {
      const answer = h.search?.(query.get("q") ?? "") ?? searchOf(h, query.get("q") ?? "");
      return answer instanceof Response ? answer : jsonResponse(200, answer);
    }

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
        locationId?: string | null;
        slot?: { row: number; col: number } | null;
        priceCents?: number | null;
        purchasedAt?: string | null;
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
      const unit = input.locationId ? h.units.find((u) => u.id === input.locationId) : null;
      if (input.locationId && !unit) return error(404, "NOT_FOUND", "We couldn't find that place.");
      const occupied = unit
        ? h.bottles
            .filter((b) => b.locationId === unit.id)
            .map((b) => ({ row: b.row!, col: b.col! }))
        : [];
      const slots = unit ? slotsFor(unit, occupied, input.quantity, input.slot ?? null) : [];
      if (slots === null) return error(409, "CONFLICT", "That spot was just taken. Pick another.");
      const ids: string[] = [];
      for (let i = 0; i < input.quantity; i += 1) {
        const slot = slots[i];
        const bottle: FakeBottle = {
          id: id("bottle"),
          wineId: input.wineId,
          year: input.year,
          imageId: input.imageId ?? null,
          locationId: unit && slot ? unit.id : null,
          row: slot?.row ?? null,
          col: slot?.col ?? null,
          priceCents: input.priceCents ?? null,
          purchasedAt: input.purchasedAt ?? null,
        };
        h.bottles.push(bottle);
        ids.push(bottle.id);
      }
      const answer: AddBottlesResult = {
        wine: wineOf(h, input.wineId),
        vintageId: `vintage-${input.wineId}:${input.year}`,
        year: input.year,
        bottleIds: ids,
        placed: slots.length,
        unplaced: ids.length - slots.length,
        placeLabel: unit?.label ?? null,
        ...(unit && input.slot ? { firstSlot: slots[0] ?? null } : {}),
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
    const h = households.get(members.get(userId)!)!;
    return route(h, userId, method, path, body, url.searchParams);
  };

  return {
    fetch,
    requests,
    household,
    /** Puts a person in a household, signed in with these access tokens. */
    member(userId: string, h: FakeHousehold, ...accessTokens: string[]) {
      members.set(userId, h.id);
      for (const t of accessTokens) tokens.set(t, userId);
    },
    /** The person's role in their household: an owner unless set otherwise. */
    role(userId: string, role: "owner" | "member") {
      roles.set(userId, role);
    },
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
