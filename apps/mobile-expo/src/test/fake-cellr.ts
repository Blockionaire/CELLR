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
 *   another bottle holds.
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
  const members = new Map<string, string>(); // user id → household id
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

  function route(h: FakeHousehold, userId: string, method: string, path: string, body: unknown) {
    if (method === "GET" && path === "/me") {
      const me: Me = {
        userId,
        email: null,
        displayName: null,
        avatarUrl: null,
        locale: "en",
        activeHouseholdId: h.id,
        households: [{ id: h.id, name: h.name } as Me["households"][number]],
      };
      return jsonResponse(200, me);
    }
    if (method === "GET" && path === "/cellar") return jsonResponse(200, cellar(h));
    if (method === "GET" && path === "/racks") return jsonResponse(200, racks(h));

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
      const { to } = body as { to: { locationId: string; row: number; col: number } };
      const previous = { locationId: bottle.locationId, row: bottle.row, col: bottle.col };
      const view = () => ({ bottle: { ...bottle, status: "in_cellar" }, previous });
      if (bottle.locationId === to.locationId && bottle.row === to.row && bottle.col === to.col)
        return jsonResponse(200, view());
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
    return route(h, userId, method, path, body);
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
