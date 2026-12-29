import {
  AI_CONSENT_VERSIONS,
  AiConsentChangeSchema,
  CLIENT_HOUSEHOLD_HEADER,
  CLIENT_PERSON_HEADER,
  ERROR_MESSAGES,
  NO_PREFERENCES,
  OTHER_PERSON_MESSAGE,
  aiConsentViews,
  avatarUrl,
  buildStats,
  buildTasteProfile,
  planWijnkelderImport,
  withoutExtras,
  slotsFor,
  summarizeJournal,
  type AddWish,
  type AiConsentRecord,
  type AddBottlesResult,
  type BottleExtras,
  type BottleView,
  type CatalogSearchHit,
  type CatalogSearchResponse,
  type CellarView,
  type HistoryView,
  type HomeView,
  type HouseholdSummary,
  type ImageRef,
  IMPORTED_BEFORE,
  type ImportCounts,
  type ImportRequest,
  type JournalView,
  type Me,
  type PlacedBottle,
  type Reminder,
  type RackUnit,
  type RackView,
  type SaveTastePreferences,
  type ScanResult,
  type StatsView,
  type TastePreferences,
  type TasteProfileView,
  type TastingView,
  type VintageDetail,
  type WineRatingsData,
  type WineSourcesData,
  type VintageInsightView,
  type WineSummary,
  type WishCardView,
  type WishlistItem,
} from "@cellr/domain";
import type { Fetch } from "../api/client";
import { fakeFriends } from "./fake-friends";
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
 * - `POST /bottles/lookup` answers what each of these keys added, `null` when those bottles are gone since;
 * - `PATCH /bottles/:id { action: "move" }` answers a bottle already on that spot as it is, and 409 for a spot
 *   another bottle holds; `to` with no place takes it off its spot; `from: "unplaced"` is refused (409) for a bottle
 *   that has another place by then;
 * - `POST /bottles` with a place: the first bottle on the spot asked for and the others on the next free ones
 *   (`slotsFor`, the server's own rule), 409 when that spot is taken, never another spot instead;
 * - `GET /catalog/search`: the household's wines and its `catalog` records whose producer and name hold the query,
 *   or what `search` answers (a 429, `available: false`);
 * - the places (`/storage`): a name is unique in a household (409); only an empty place is deleted (409), and only by
 *   the household's owner (403); a size that leaves a bottle without its spot is 409; a place that is not there is 404;
 * - `PATCH /bottles/:id { action: "open" }` opens a bottle only while it is in the cellar (else 409, "That bottle has
 *   already been opened."), and `{ action: "restore" }` answers a bottle that is in the cellar already as it is;
 * - a profile is written once (a second ask answers the stored one), a value at most once until `nextValuationAt`
 *   (else 409); without a current wine consent both answer 403 CONSENT_REQUIRED and the AI is not asked;
 * - a tasting is one per person and bottle (`PUT` replaces it), only for an opened bottle; a favourite is per person;
 * - what was paid (`PATCH /cellar/:id/purchase`) goes on every bottle of the vintage in the cellar; what is known about
 *   a bottle (`PUT /bottles/:id/extras`) replaces what was known;
 * - `POST /images` keeps a photo each time it is called; `PUT /cellar/:id/photo` puts one the household keeps on a
 *   vintage it has (else 404), and `DELETE` takes it off, also when there is none;
 * - `POST /wines/:id/merge` moves everything to the other wine and removes this one: a repeat answers 404;
 * - sources and ratings answer 404 until a test gives them (the server's switches are off);
 * - `PATCH /bottles/:id { action: "setYear" }` moves one bottle that is in the cellar (else 409) to that year of its wine,
 *   and names that vintage, also when it has it already;
 * - `PUT /me/avatar` takes a multipart `photo` as the person's one photo, `DELETE` answers `Me` without one; `GET /export` is the active household's;
 * - the wishlist: one wish per wine and vintage in a household (409, "That wine is already on your wishlist."), and a
 *   wish that is not there is 404; the ratings are the person's own per household, the taste answers the
 *   person's own in every household; the taste profile, the
 *   ratings' summary and the statistics are worked out by the domain, as the server does;
 * - households: a person may be signed in with none, and then every household route answers 404 "Create or join a
 *   household first." (server/services.ts); `POST /households` makes a new one every time it is called (no key) and
 *   makes it active when none is; `POST /households/join` answers a wrong, expired or used-up code alike
 *   (INVITE_INVALID), answers a person who already belongs with that household without spending a use, and makes the
 *   household active when none is; `PUT /households/active` only for a household of theirs; `GET /me` lists every
 *   household the person is in, with their role in each, and an active household only while it is one of them;
 * - `DELETE /me { email }` wants the account's own address (422), is refused while the person is the only owner of a
 *   household others are still in (409, the server's sentence), and otherwise deletes the households only they were
 *   in, leaves the others and ends every session of theirs (server/account/service.ts); `DELETE /households/:id` is
 *   the owner's (403); `DELETE /households/:id/members/:userId` is leaving with my own id, else the owner's (403);
 * - `POST /import/wijnkelder` only reports while `dryRun` is set, and otherwise ADDS EVERYTHING EVERY TIME, as the real
 *   one does (server/cellar/import-run.ts): it has no idempotency key;
 * - `GET` and `PUT /catalog-contribution`: each person's own choice, where the owner collects unless someone says no;
 * - friends, sharing and recommendations: fake-friends.ts.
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
  /** Its size, in millilitres; not told by the places when left out (a server from before it was). */
  formatMl?: number;
  priceCents?: number | null;
  purchasedAt?: string | null;
  /** In the cellar unless set. */
  status?: "in_cellar" | "opened" | "gifted" | "removed";
  openedAt?: string | null;
}

export interface FakeTasting {
  userId: string;
  bottleId: string;
  score: number | null;
  descriptors: TastingView["descriptors"];
  note: string | null;
}

/** An import this household keeps (migration 0091). */
interface FakeImport {
  key: string;
  file: string;
  by: string;
  at: string;
  counts: ImportCounts;
}

export interface FakeHousehold {
  id: string;
  name: string;
  wines: WineSummary[];
  bottles: FakeBottle[];
  units: Omit<RackUnit, "bottles" | "used" | "free" | "capacity">[];
  /** idempotencyKey → the request it came with and the first answer. */
  adds: Map<string, { request: string; answer: AddBottlesResult }>;
  /** The Wijnkelder backups brought over; undefined: a server from before migration 0091. */
  imports?: FakeImport[];
  /** What the next photo is read as. */
  scan: (imageId: string) => Omit<ScanResult, "image">;
  /** Records of external sources the search finds besides the household's wines. */
  catalog: CatalogSearchHit[];
  /** Answers a search instead of the default (a refusal, `available: false`); undefined: the default. */
  search?: (query: string) => Response | CatalogSearchResponse | undefined;
  tastings: FakeTasting[];
  /** `${userId}:${wineId}` of every starred wine. */
  favorites: Set<string>;
  /** What `GET /reminders` answers. */
  reminders: Reminder[];
  /** What is known about a bottle, by its id. */
  extras: Map<string, BottleExtras>;
  /** The photos the household keeps, in the order they came. */
  images: string[];
  /** `${vintageId}:${side}` → the photo the wine wears. */
  photos: Map<string, string>;
  /** Undefined: the server does not show them (404). */
  sources?: WineSourcesData;
  ratings?: WineRatingsData;
  /** What is stored of a vintage's profile and value (nothing: `NO_INSIGHT`). */
  insights: Map<string, Partial<VintageInsightView>>;
  /**
   * What the AI would answer when it is asked; null: nothing useful (a 404 for a value). With a `priceMiss` that no price
   * was found is also kept, as the server does since 0090.
   */
  ai: (kind: "profile" | "value") => Partial<VintageInsightView> | null;
  wishes: Omit<WishlistItem, "inCellar">[];
}

/** A vintage the AI was never asked about. */
const NO_INSIGHT: VintageInsightView = {
  ready: true,
  insight: null,
  myValueCents: null,
  currency: "EUR",
  valuationsReady: true,
  valuation: null,
  valueHistory: [],
  nextValuationAt: null,
};

/** An invite code of a household, as `create_invite` keeps it. */
interface FakeInvite {
  householdId: string;
  uses: number;
  maxUses: number;
  expired: boolean;
}

export interface SentRequest {
  method: string;
  path: string;
  authorization: string | null;
  /** The person header (H5): whom the app believes it acts for. */
  person: string | null;
  /** The household header (R-NAT-7): the household the write is meant for. */
  household: string | null;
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

/** When to drink a wine nobody knows a window of. */
const NO_WINDOW: VintageDetail["drink"] = {
  phase: "unknown",
  from: null,
  until: null,
  urgency: 0,
  yearsUntilOpen: null,
  yearsLeft: null,
  position: null,
  source: "estimate",
  reliable: false,
  uncertain: false,
};

export function fakeCellr() {
  const households = new Map<string, FakeHousehold>();
  /** access token → user id */
  const tokens = new Map<string, string>();
  const members = new Map<string, string>(); // user id → the active household's id
  const belongs = new Map<string, Set<string>>(); // user id → every household they are in
  const names = new Map<string, string>(); // user id → display name
  const locales = new Map<string, string>(); // user id → the account's language ("en" until set, as the database has it)
  /** By person, whatever household is active (`taste_preferences` has only a user id): their taste answers. */
  const tastes = new Map<string, TastePreferences>();
  const invites = new Map<string, FakeInvite>(); // code → invite
  const roles = new Map<string, "owner" | "member">(); // "user@household", or "user" for all → role (owner unless set)
  const emails = new Map<string, string>(); // user id → e-mail address
  const avatars = new Map<string, string>(); // user id → the photo's path in the API
  const deletedUsers = new Set<string>();
  /**
   * AI consent (#294): off, the server sends no `aiConsent` and reads every label (a server from before it); on,
   * `GET /me` answers each person's own consent, `PATCH /me { aiConsent }` changes it by the server's rules, and a
   * scan without a current wine consent answers reason "consent" (the photo kept, nothing sent).
   */
  let consentOn = false;
  /** The database's consent generation (migration 0082); null: a choice cannot be recorded yet. */
  let consentGeneration: string | null = "c0000000-0000-4000-8000-000000000001";
  /** Whether the request being answered says it knows about consent (`x-cellr-ai-consent: 1`). */
  let aware = false;
  const consents = new Map<string, AiConsentRecord>(); // user id → wine record
  const wineCurrent = (userId: string) =>
    aiConsentViews([...(consents.has(userId) ? [consents.get(userId)!] : [])]).wine.current;
  const requests: SentRequest[] = [];
  /** The people whose scan was refused for consent (nothing went to the AI). */
  const consentRefusals: string[] = [];
  /** Every AI call for a profile or a value, as "kind vintageId". */
  const aiCalls: string[] = [];
  let next = 1;
  const id = (prefix: string) => `${prefix}-${next++}`;
  const friends = fakeFriends(id);
  const contributions = new Map<string, boolean>(); // user id → their choice

  const household = (name: string, wines: WineSummary[] = []): FakeHousehold => {
    const h: FakeHousehold = {
      id: id("house"),
      name,
      wines,
      bottles: [],
      units: [],
      adds: new Map(),
      tastings: [],
      favorites: new Set(),
      scan: () => ({
        outcome: "unread",
        facts: null,
        matches: [],
        reason: "ai-off",
        labelCorners: null,
      }),
      catalog: [],
      reminders: [],
      extras: new Map(),
      images: [],
      photos: new Map(),
      insights: new Map(),
      ai: () => null,
      wishes: [],
    };
    households.set(h.id, h);
    return h;
  };

  const wineOf = (h: FakeHousehold, wineId: string) => h.wines.find((w) => w.id === wineId)!;

  const inCellar = (b: FakeBottle) => (b.status ?? "in_cellar") === "in_cellar";
  const vintageOf = (b: Pick<FakeBottle, "wineId" | "year">) => `vintage-${b.wineId}:${b.year}`;
  const labelOf = (h: FakeHousehold, locationId: string | null) =>
    locationId === null ? null : (h.units.find((u) => u.id === locationId)?.label ?? null);

  const cellar = (h: FakeHousehold, userId: string): CellarView => {
    type Item = CellarView["items"][number];
    const items = new Map<string, Item>();
    for (const b of h.bottles.filter(inCellar)) {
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
          favorite: h.favorites.has(`${userId}:${wine.id}`),
          rating: null,
          drink: { ...NO_WINDOW },
        } as unknown as Item);
      item.count += 1;
      if (b.locationId === null) item.unplaced += 1;
      else {
        const label = h.units.find((u) => u.id === b.locationId)!.label;
        if (!item.places.includes(label)) item.places.push(label);
      }
      items.set(key, item);
    }
    return { items: [...items.values()], bottleCount: h.bottles.filter(inCellar).length };
  };

  const bottleView = (h: FakeHousehold, b: FakeBottle): BottleView => ({
    id: b.id,
    status: b.status ?? "in_cellar",
    locationId: b.locationId,
    locationLabel: labelOf(h, b.locationId),
    row: b.row,
    col: b.col,
    priceCents: b.priceCents ?? null,
    currency: b.priceCents != null ? "EUR" : null,
    purchasedAt: b.purchasedAt ?? null,
    addedAt: "2026-12-01T10:00:00Z",
    openedAt: b.openedAt ?? null,
  });

  const tastingView = (t: FakeTasting, vintageId: string, userId: string): TastingView => ({
    id: `tasting-${t.userId}-${t.bottleId}`,
    vintageId,
    bottleId: t.bottleId,
    userId: t.userId,
    userName: null,
    score: t.score,
    descriptors: t.descriptors,
    note: t.note,
    tastedAt: "2026-12-02T20:00:00Z",
    mine: t.userId === userId,
  });

  const vintage = (h: FakeHousehold, userId: string, vintageId: string): VintageDetail | null => {
    const bottles = h.bottles.filter((b) => vintageOf(b) === vintageId);
    const first = bottles[0];
    if (!first) return null;
    const wine = wineOf(h, first.wineId);
    const ids = new Set(bottles.map((b) => b.id));
    const photo = (side: "front" | "back"): ImageRef | null => {
      const imageId = h.photos.get(`${vintageId}:${side}`);
      return imageId ? { id: imageId, blurColor: null, width: 1200, height: 1600 } : null;
    };
    return {
      vintageId,
      drink: { ...NO_WINDOW },
      wine: { ...wine, appellation: null, favorite: h.favorites.has(`${userId}:${wine.id}`) },
      year: first.year,
      image: photo("front"),
      backImage: photo("back"),
      bottles: bottles.filter(inCellar).map((b) => bottleView(h, b)),
      opened: bottles.filter((b) => b.status === "opened").map((b) => bottleView(h, b)),
      tastings: h.tastings
        .filter((t) => ids.has(t.bottleId))
        .map((t) => tastingView(t, vintageId, userId)),
      averagePriceCents: null,
      currency: null,
    };
  };

  const history = (h: FakeHousehold, userId: string): HistoryView => ({
    items: h.bottles
      .filter((b) => !inCellar(b))
      .map((b) => {
        const wine = wineOf(h, b.wineId);
        const mine = h.tastings.find((t) => t.userId === userId && t.bottleId === b.id);
        return {
          bottleId: b.id,
          vintageId: vintageOf(b),
          producer: wine.producer,
          wineName: wine.name,
          type: wine.type,
          year: b.year,
          status: b.status as "opened" | "gifted" | "removed",
          at: b.openedAt ?? "2026-12-02T20:00:00Z",
          myScore: mine?.score ?? null,
        };
      }),
  });

  const racked = (h: FakeHousehold, b: FakeBottle): PlacedBottle => {
    const wine = wineOf(h, b.wineId);
    return {
      bottleId: b.id,
      vintageId: vintageOf(b),
      producer: wine.producer,
      wineName: wine.name,
      type: wine.type,
      year: b.year,
      region: wine.region,
      countryCode: wine.countryCode,
      row: b.row,
      col: b.col,
      ...(b.formatMl === undefined ? {} : { formatMl: b.formatMl }),
      image: null,
    };
  };

  const racks = (h: FakeHousehold): RackView => ({
    units: h.units.map((u) => {
      const bottles = h.bottles.filter((b) => b.locationId === u.id).map((b) => racked(h, b));
      const capacity = u.rows * u.cols;
      return { ...u, bottles, capacity, used: bottles.length, free: capacity - bottles.length };
    }),
    unplaced: h.bottles
      .filter((b) => inCellar(b) && b.locationId === null)
      .map((b) => racked(h, b)),
  });

  const error = (status: number, code: string, message = "", extra: Record<string, unknown> = {}) =>
    jsonResponse(status, { error: { code, message, retryable: status >= 500, ...extra } });

  const roleIn = (userId: string, householdId: string) =>
    roles.get(`${userId}@${householdId}`) ?? roles.get(userId) ?? "owner";
  const people = (householdId: string) =>
    [...belongs].filter(([, set]) => set.has(householdId)).map(([user]) => user);
  /** The active household, while it exists and is one of theirs (the server forgets any other). */
  const activeOf = (userId: string) => {
    const active = members.get(userId);
    return active && households.has(active) && belongs.get(userId)?.has(active) ? active : null;
  };

  const join = (userId: string, householdId: string, role?: "owner" | "member") => {
    const mine = belongs.get(userId) ?? new Set<string>();
    mine.add(householdId);
    belongs.set(userId, mine);
    if (role) roles.set(`${userId}@${householdId}`, role);
    if (!activeOf(userId)) members.set(userId, householdId); // `coalesce(active_household_id, …)`
  };

  const summary = (userId: string, householdId: string): HouseholdSummary => {
    const h = households.get(householdId)!;
    return {
      id: h.id,
      name: h.name,
      currency: "EUR",
      role: roleIn(userId, householdId),
      memberCount: people(householdId).length,
    };
  };

  const meOf = (userId: string): Me => ({
    userId,
    email: emails.get(userId) ?? null,
    displayName: names.get(userId) ?? null,
    avatarUrl: avatars.get(userId) ?? null,
    locale: locales.get(userId) ?? "en",
    activeHouseholdId: activeOf(userId),
    households: [...(belongs.get(userId) ?? [])]
      .filter((id) => households.has(id))
      .map((id) => summary(userId, id)),
    ...(consentOn
      ? {
          aiConsent: aiConsentViews(
            consents.has(userId) ? [consents.get(userId)!] : [],
            consentGeneration,
          ),
        }
      : {}),
  });

  /** `PATCH /me { aiConsent }` by the server's rules (server/households/service.ts, migration 0082). */
  const changeConsent = (userId: string, patch: Record<string, unknown>) => {
    if (!consentOn) return error(400, "VALIDATION");
    if (Object.keys(patch).length !== 1)
      return error(400, "VALIDATION", "Change your choice about the AI on its own.");
    const parsed = AiConsentChangeSchema.safeParse(patch.aiConsent);
    if (!parsed.success || parsed.data.purpose !== "wine") return error(400, "VALIDATION");
    const change = parsed.data;
    if (change.userId !== userId) return error(409, "PERSON_CHANGED", OTHER_PERSON_MESSAGE);
    if (consentGeneration === null)
      return error(409, "CONFLICT", "Your choice about the AI can't be saved yet.");
    const record = consents.get(userId);
    const revision = record?.revision ?? 0;
    const at = new Date(Date.UTC(2026, 11, 22, 10, next++)).toISOString();
    if (change.given) {
      if (change.version !== AI_CONSENT_VERSIONS.wine)
        return error(
          409,
          "CONFLICT",
          "The text about the AI has changed. Read it again and choose.",
        );
      if (change.revision !== revision || change.generation !== consentGeneration)
        return error(
          409,
          "CONFLICT",
          "Your choice about the AI changed in the meantime. Look at it again and choose.",
        );
      consents.set(userId, {
        purpose: "wine",
        version: change.version,
        givenAt: at,
        withdrawnAt: null,
        revision: revision + 1,
      });
    } else
      consents.set(userId, {
        purpose: "wine",
        version: record?.version ?? null,
        givenAt: record?.givenAt ?? null,
        withdrawnAt: at,
        revision: revision + 1,
      });
    return jsonResponse(200, meOf(userId));
  };

  /** A household is gone: nobody is in it, and it is nobody's active one. */
  const drop = (householdId: string) => {
    households.delete(householdId);
    for (const set of belongs.values()) set.delete(householdId);
    for (const [user, active] of [...members]) if (active === householdId) members.delete(user);
  };
  const home = (h: FakeHousehold, userId: string): HomeView => {
    const units = racks(h).units;
    const items = cellar(h, userId).items;
    return {
      generatedAt: "2026-12-22T18:00:00.000Z",
      bottleCount: h.bottles.length,
      wineCount: new Set(h.bottles.map((b) => b.wineId)).size,
      valueCents: null,
      pricedCount: 0,
      currency: "EUR",
      capacity: units.reduce((n, u) => n + u.capacity, 0),
      used: units.reduce((n, u) => n + u.used, 0),
      unplaced: h.bottles.filter((b) => b.locationId === null).length,
      recentlyAdded: items,
      drinkSoon: [],
      atPeak: [],
      recentlyOpened: [],
      tonight: [],
    };
  };

  const wishView = (h: FakeHousehold, wish: FakeHousehold["wishes"][number]): WishlistItem => ({
    ...wish,
    inCellar: h.bottles.filter((b) => inCellar(b) && b.wineId === wish.wineId).length,
  });

  /** A person's own tastings with their bottle and wine. */
  const tasted = (h: FakeHousehold, userId: string) =>
    h.tastings
      .filter((t) => t.userId === userId)
      .flatMap((t) => {
        const bottle = h.bottles.find((b) => b.id === t.bottleId);
        const wine = bottle && h.wines.find((w) => w.id === bottle.wineId);
        return bottle && wine ? [{ t, bottle, wine }] : [];
      });

  const journal = (h: FakeHousehold, userId: string): JournalView => {
    const mine = tasted(h, userId);
    return {
      ready: true,
      truncated: false,
      entries: mine.map(({ t, bottle, wine }) => ({
        tastingId: `tasting-${userId}-${t.bottleId}`,
        vintageId: vintageOf(bottle),
        wineId: wine.id,
        bottleId: t.bottleId,
        editable: true,
        wineAvailable: true,
        producer: wine.producer,
        wineName: wine.name,
        year: bottle.year,
        type: wine.type,
        image: null,
        score: t.score,
        descriptors: t.descriptors,
        note: t.note,
        tastedAt: "2026-12-02T20:00:00Z",
      })),
      summary: summarizeJournal(mine.map(({ t, wine }) => ({ wineId: wine.id, score: t.score }))),
    };
  };

  const taste = (h: FakeHousehold, userId: string): TasteProfileView =>
    buildTasteProfile(
      tasted(h, userId).map(({ t, bottle, wine }) => ({
        wineId: wine.id,
        vintageId: vintageOf(bottle),
        producer: wine.producer,
        wineName: wine.name,
        year: bottle.year,
        type: wine.type,
        region: wine.region,
        appellation: null,
        score: t.score,
        grapes: [],
        structure: null,
      })),
      tastes.get(userId) ?? NO_PREFERENCES,
    );

  const stats = (h: FakeHousehold): StatsView => {
    const wineOf = (b: FakeBottle) => {
      const wine = h.wines.find((w) => w.id === b.wineId)!;
      return {
        vintageId: vintageOf(b),
        wineId: wine.id,
        producer: wine.producer,
        wineName: wine.name,
        type: wine.type,
        year: b.year,
        region: wine.region,
        appellation: null,
        countryCode: wine.countryCode,
        priceCents: b.priceCents ?? null,
      };
    };
    return buildStats({
      bottles: h.bottles.filter(inCellar).map(wineOf),
      opened: h.bottles
        .filter((b) => b.openedAt)
        .map((b) => ({ ...wineOf(b), openedAt: b.openedAt! })),
      scores: h.tastings.flatMap((t) => {
        const bottle = h.bottles.find((b) => b.id === t.bottleId);
        return bottle && t.score !== null ? [{ vintageId: vintageOf(bottle), score: t.score }] : [];
      }),
      values: [],
      currency: "EUR",
      now: new Date("2026-12-22T18:00:00.000Z"),
    });
  };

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

  /** The routes a person without a household can use (onboarding). Null: not one of them. */
  function personRoute(userId: string, method: string, path: string, body: unknown) {
    if (method === "GET" && path === "/me") return jsonResponse(200, meOf(userId));
    if (path === "/catalog-contribution") {
      if (method === "PUT") contributions.set(userId, (body as { contribute: boolean }).contribute);
      const contribute = contributions.get(userId) ?? null;
      return jsonResponse(200, { mode: "opt_out", contribute, active: contribute !== false });
    }
    if (method === "PATCH" && path === "/me") {
      if ((body as Record<string, unknown>).aiConsent !== undefined)
        return changeConsent(userId, body as Record<string, unknown>);
      const { displayName, locale } = body as { displayName?: string; locale?: string };
      if (displayName !== undefined) names.set(userId, displayName.trim());
      if (locale !== undefined) locales.set(userId, locale);
      return jsonResponse(200, meOf(userId));
    }
    if (method === "PUT" && path === "/me/avatar") {
      const photo = (body as ReceivedUpload).files?.get("photo");
      if (!photo) return error(422, "VALIDATION");
      avatars.set(userId, avatarUrl(userId, `${userId}/${next++}.jpg`)!);
      return jsonResponse(200, meOf(userId));
    }
    if (method === "DELETE" && path === "/me/avatar") {
      avatars.delete(userId);
      return jsonResponse(200, meOf(userId));
    }
    if (method === "POST" && path === "/households") {
      const made = household((body as { name: string }).name.trim());
      join(userId, made.id, "owner");
      return jsonResponse(201, summary(userId, made.id));
    }
    if (method === "POST" && path === "/households/join") {
      const code = (body as { code: string }).code;
      const invite = invites.get(code);
      if (!invite || invite.expired || invite.uses >= invite.maxUses)
        return error(
          400,
          "INVITE_INVALID",
          "That invite code didn't work. Check it, or ask for a new one.",
        );
      if (!belongs.get(userId)?.has(invite.householdId)) {
        invite.uses += 1;
        join(userId, invite.householdId, "member");
      } else if (!activeOf(userId)) members.set(userId, invite.householdId);
      return jsonResponse(200, summary(userId, invite.householdId));
    }
    if (method === "PUT" && path === "/households/active") {
      const { householdId } = body as { householdId: string };
      if (!belongs.get(userId)?.has(householdId)) return error(404, "NOT_FOUND");
      members.set(userId, householdId);
      return jsonResponse(200, meOf(userId));
    }
    const one = /^\/households\/([^/]+)$/.exec(path);
    if (method === "GET" && one) {
      const id = decodeURIComponent(one[1]!);
      const mine = meOf(userId).households.find((x) => x.id === id);
      if (!mine) return error(404, "NOT_FOUND");
      return jsonResponse(200, {
        ...mine,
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
      if (!belongs.get(userId)?.has(id)) return error(404, "NOT_FOUND");
      if (roleIn(userId, id) !== "owner")
        return error(403, "FORBIDDEN", "Only the household's owner can do that.");
      drop(id);
      return new Response(null, { status: 204 });
    }
    const membership = /^\/households\/([^/]+)\/members\/([^/]+)$/.exec(path);
    if (method === "DELETE" && membership) {
      // server/households/service.ts `removeMember`: leave one of mine, or remove someone from one I own
      const id = decodeURIComponent(membership[1]!);
      const target = decodeURIComponent(membership[2]!);
      if (!belongs.get(userId)?.has(id) || !households.has(id)) return error(404, "NOT_FOUND");
      if (target !== userId && roleIn(userId, id) !== "owner")
        return error(403, "FORBIDDEN", "Only the household's owner can do that.");
      if (!belongs.get(target)?.delete(id)) return error(404, "NOT_FOUND");
      return new Response(null, { status: 204 });
    }
    if (method === "DELETE" && path === "/me") {
      const { email } = body as { email: string };
      const own = emails.get(userId);
      if (!own || email.trim().toLowerCase() !== own.toLowerCase())
        return error(422, "VALIDATION", "Type your email address exactly to confirm.");
      const mine = [...(belongs.get(userId) ?? [])];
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
      for (const id of mine) if (people(id).length === 1) drop(id);
      belongs.delete(userId);
      members.delete(userId);
      for (const [token, owner] of [...tokens]) if (owner === userId) tokens.delete(token);
      deletedUsers.add(userId);
      return new Response(null, { status: 204 });
    }
    return null;
  }

  function route(
    h: FakeHousehold,
    userId: string,
    method: string,
    path: string,
    body: unknown,
    query: URLSearchParams = new URLSearchParams(),
  ) {
    if (method === "GET" && path === "/home") return jsonResponse(200, home(h, userId));
    if (method === "GET" && path === "/reminders")
      return jsonResponse(200, { ready: true, items: h.reminders });
    if (method === "GET" && path === "/cellar") return jsonResponse(200, cellar(h, userId));
    if (method === "GET" && path === "/cellar/history")
      return jsonResponse(200, history(h, userId));
    const insight = /^\/cellar\/([^/]+)\/insight$/.exec(path);
    const value = /^\/cellar\/([^/]+)\/value$/.exec(path);
    if (insight || (value && method === "POST")) {
      const vintageId = decodeURIComponent((insight ?? value)![1]!);
      if (!vintage(h, userId, vintageId)) return error(404, "NOT_FOUND");
      const stored = { ...NO_INSIGHT, ...h.insights.get(vintageId) };
      const keep = (more: Partial<VintageInsightView>) => {
        h.insights.set(vintageId, { ...h.insights.get(vintageId), ...more });
        return jsonResponse(200, { ...stored, ...more });
      };
      if (method === "GET") return jsonResponse(200, stored);
      if (method === "PUT") return keep(body as { myValueCents: number | null });
      if (method === "POST") {
        const kind = value ? "value" : "profile";
        if (kind === "profile" && stored.insight) return jsonResponse(200, stored);
        if (consentOn && !wineCurrent(userId)) return error(403, "CONSENT_REQUIRED");
        if (kind === "value" && stored.nextValuationAt) return error(409, "CONFLICT");
        aiCalls.push(`${kind} ${vintageId}`);
        const answer = h.ai(kind);
        if (answer?.priceMiss) keep(answer);
        return answer && !answer.priceMiss
          ? keep(answer)
          : value
            ? error(404, "NOT_FOUND", "No price with a trustworthy source was found.")
            : error(503, "AI_UNAVAILABLE");
      }
    }
    const extrasOf = /^\/cellar\/([^/]+)\/extras$/.exec(path);
    if (method === "GET" && extrasOf) {
      const vintageId = decodeURIComponent(extrasOf[1]!);
      return jsonResponse(200, {
        ready: true,
        items: h.bottles
          .filter((b) => vintageOf(b) === vintageId && h.extras.has(b.id))
          .map((b) => ({ bottleId: b.id, ...h.extras.get(b.id)! })),
      });
    }
    const aboutBottle = /^\/bottles\/([^/]+)\/extras$/.exec(path);
    if (method === "PUT" && aboutBottle) {
      const bottleId = decodeURIComponent(aboutBottle[1]!);
      if (!h.bottles.some((b) => b.id === bottleId)) return error(404, "NOT_FOUND");
      h.extras.set(bottleId, body as BottleExtras);
      return jsonResponse(200, { bottleId, ...(body as BottleExtras) });
    }
    const purchase = /^\/cellar\/([^/]+)\/purchase$/.exec(path);
    if (method === "PATCH" && purchase) {
      const vintageId = decodeURIComponent(purchase[1]!);
      const bottles = h.bottles.filter((b) => vintageOf(b) === vintageId && inCellar(b));
      if (bottles.length === 0) return error(404, "NOT_FOUND");
      for (const b of bottles) Object.assign(b, body as Partial<FakeBottle>);
      return jsonResponse(200, { updated: bottles.length });
    }
    if (method === "POST" && path === "/images") {
      const upload = body as ReceivedUpload | undefined;
      if (!upload?.files || upload.contentLength !== String(upload.byteLength))
        return error(400, "VALIDATION");
      if (!upload.files.get("photo")?.bytes.byteLength) return error(400, "VALIDATION");
      const imageId = id("image");
      h.images.push(imageId);
      return jsonResponse(201, { id: imageId, blurColor: null, width: 1200, height: 1600 });
    }
    const wear = /^\/cellar\/([^/]+)\/photo$/.exec(path);
    if (wear && (method === "PUT" || method === "DELETE")) {
      const vintageId = decodeURIComponent(wear[1]!);
      if (!h.bottles.some((b) => vintageOf(b) === vintageId)) return error(404, "NOT_FOUND");
      if (method === "DELETE") {
        h.photos.delete(`${vintageId}:${query.get("side") ?? "front"}`);
        return new Response(null, { status: 204 });
      }
      const { imageId, side } = body as { imageId: string; side: string };
      if (!h.images.includes(imageId))
        return error(404, "NOT_FOUND", "We couldn't find that photo.");
      h.photos.set(`${vintageId}:${side}`, imageId);
      return jsonResponse(200, { vintageId, imageId, attached: true });
    }
    const merge = /^\/wines\/([^/]+)\/merge$/.exec(path);
    if (method === "GET" && merge) {
      const both = [decodeURIComponent(merge[1]!), query.get("into")];
      if (!both.every((id) => h.wines.some((w) => w.id === id)))
        return error(404, "NOT_FOUND", "We couldn't find that wine.");
      return jsonResponse(200, { shared: false, grapes: false, alcohol: false, reviews: 0 });
    }
    if (method === "POST" && merge) {
      const source = decodeURIComponent(merge[1]!);
      const { intoWineId, year } = body as { intoWineId: string; year: number | null };
      if (!h.wines.some((w) => w.id === source) || !h.wines.some((w) => w.id === intoWineId))
        return error(404, "NOT_FOUND", "We couldn't find that wine.");
      const moved = h.bottles.filter((b) => b.wineId === source);
      for (const b of moved) b.wineId = intoWineId;
      h.wines = h.wines.filter((w) => w.id !== source);
      return jsonResponse(200, {
        moved: moved.length,
        wineId: intoWineId,
        vintageId: vintageOf({ wineId: intoWineId, year }),
      });
    }
    const about = /^\/wines\/([^/]+)\/(sources|ratings)$/.exec(path);
    if (method === "GET" && about) {
      const answer = h[about[2] as "sources" | "ratings"];
      return answer ? jsonResponse(200, answer) : error(404, "NOT_FOUND");
    }
    if (method === "GET" && path === "/export")
      return jsonResponse(200, {
        app: "cellr",
        version: 1,
        exportedAt: "2026-12-22T19:00:00.000Z",
        household: { name: h.name, currency: "EUR" },
        places: [],
        bottles: h.bottles.map((b) => ({ wine: wineOf(h, b.wineId).name, vintage: b.year })),
        tastings: [],
        favorites: [],
        wishlist: [],
      });
    const one = /^\/cellar\/([^/]+)$/.exec(path);
    if (method === "GET" && one) {
      const detail = vintage(h, userId, decodeURIComponent(one[1]!));
      return detail
        ? jsonResponse(200, detail)
        : error(404, "NOT_FOUND", "We couldn't find that wine.");
    }

    const tasting = /^\/bottles\/([^/]+)\/tasting$/.exec(path);
    if (tasting && (method === "PUT" || method === "DELETE")) {
      const bottleId = decodeURIComponent(tasting[1]!);
      const bottle = h.bottles.find((b) => b.id === bottleId);
      if (!bottle) return error(404, "NOT_FOUND", "We couldn't find that bottle.");
      const mine = (t: FakeTasting) => t.userId === userId && t.bottleId === bottleId;
      if (method === "DELETE") {
        const before = h.tastings.length;
        h.tastings = h.tastings.filter((t) => !mine(t));
        return jsonResponse(200, { deleted: h.tastings.length < before });
      }
      if (inCellar(bottle))
        return error(409, "CONFLICT", "Open the bottle first, then tell us how it was.");
      const input = body as Omit<FakeTasting, "userId" | "bottleId">;
      const saved: FakeTasting = { userId, bottleId, ...input };
      h.tastings = [...h.tastings.filter((t) => !mine(t)), saved];
      return jsonResponse(200, tastingView(saved, vintageOf(bottle), userId));
    }

    const favorite = /^\/wines\/([^/]+)\/favorite$/.exec(path);
    if (method === "PUT" && favorite) {
      const wineId = decodeURIComponent(favorite[1]!);
      if (!h.wines.some((w) => w.id === wineId)) return error(404, "NOT_FOUND");
      const { favorite: on } = body as { favorite: boolean };
      if (on) h.favorites.add(`${userId}:${wineId}`);
      else h.favorites.delete(`${userId}:${wineId}`);
      return jsonResponse(200, { wineId, favorite: on });
    }
    const editWine = /^\/wines\/([^/]+)$/.exec(path);
    if (method === "PATCH" && editWine) {
      const wine = h.wines.find((w) => w.id === decodeURIComponent(editWine[1]!));
      if (!wine) return error(404, "NOT_FOUND");
      Object.assign(wine, body as Partial<WineSummary>);
      return jsonResponse(200, { ...wine, appellation: null, favorite: false });
    }
    if (method === "GET" && path === "/tastings/mine") return jsonResponse(200, journal(h, userId));
    if (method === "GET" && path === "/taste-profile") return jsonResponse(200, taste(h, userId));
    if (method === "PUT" && path === "/taste-profile/preferences") {
      const { onboarded, ...answers } = body as SaveTastePreferences;
      const before = tastes.get(userId)?.onboarded ?? false;
      tastes.set(userId, { ...answers, onboarded: onboarded ?? before });
      return jsonResponse(200, taste(h, userId));
    }
    if (method === "GET" && path === "/stats") return jsonResponse(200, stats(h));

    const wished = (wineId: string, year: number | null, except?: string) =>
      h.wishes.some((w) => w.wineId === wineId && w.year === year && w.id !== except);
    const alreadyWished = () => error(409, "CONFLICT", "That wine is already on your wishlist.");
    if (method === "GET" && path === "/wishlist")
      return jsonResponse(200, {
        ready: true,
        currency: "EUR",
        items: h.wishes.map((w) => wishView(h, w)),
      });
    if (method === "POST" && path === "/wishlist") {
      const input = body as AddWish;
      const wine = h.wines.find((w) => w.id === input.wineId);
      if (!wine) return error(404, "NOT_FOUND", "We couldn't find that wine.");
      if (wished(wine.id, input.year)) return alreadyWished();
      const wish = {
        id: id("wish"),
        wineId: wine.id,
        producer: wine.producer,
        wineName: wine.name,
        type: wine.type,
        region: wine.region,
        countryCode: wine.countryCode,
        year: input.year,
        note: input.note,
        maxPriceCents: input.maxPriceCents,
        addedAt: "2026-12-22T18:00:00.000Z",
      };
      h.wishes.unshift(wish);
      return jsonResponse(201, wishView(h, wish));
    }
    const wishPath = /^\/wishlist\/([^/]+)$/.exec(path);
    if (wishPath) {
      const wish = h.wishes.find((w) => w.id === decodeURIComponent(wishPath[1]!));
      if (!wish) return error(404, "NOT_FOUND");
      if (method === "GET") {
        const card: WishCardView = {
          wish: wishView(h, wish),
          wine: { appellation: null, grapes: [] },
          image: null,
          art: null,
          currency: "EUR",
          vintages: [],
          tastings: [],
          profile: null,
        };
        return jsonResponse(200, card);
      }
      if (method === "PATCH") {
        const patch = body as Partial<Pick<WishlistItem, "year" | "note" | "maxPriceCents">>;
        if (patch.year !== undefined && wished(wish.wineId, patch.year, wish.id))
          return alreadyWished();
        Object.assign(wish, patch);
        return jsonResponse(200, wishView(h, wish));
      }
      if (method === "DELETE") {
        h.wishes.splice(h.wishes.indexOf(wish), 1);
        return new Response(null, { status: 204 });
      }
    }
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
        const { label, ...shape } = body as Partial<Omit<typeof unit, "id">>;
        if (label !== undefined && nameTaken(label.trim(), unit.id))
          return error(409, "CONFLICT", "You already have a place with that name.");
        const next = { ...unit, ...shape, ...(label === undefined ? {} : { label: label.trim() }) };
        const left = h.bottles.some(
          (b) => b.locationId === unit.id && ((b.row ?? 0) > next.rows || (b.col ?? 0) > next.cols),
        );
        if (left)
          return error(
            409,
            "CONFLICT",
            "There are still bottles in the part you're removing. Move them first.",
          );
        Object.assign(unit, next);
        return jsonResponse(200, placeView(unit));
      }
      if (method === "DELETE") {
        if (placeView(unit).used > 0)
          return error(409, "CONFLICT", "There are still bottles in it. Move them out first.");
        if (roleIn(userId, h.id) !== "owner")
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
        ...(consentOn && !wineCurrent(userId)
          ? {
              outcome: "unread",
              facts: null,
              matches: [],
              // a build that does not say it knows about consent is told what it already understands
              reason: aware ? "consent" : "ai-off",
              labelCorners: null,
            }
          : h.scan(imageId)),
      };
      if (consentOn && !wineCurrent(userId)) consentRefusals.push(userId);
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

    if (method === "POST" && path === "/bottles/lookup") {
      const { keys } = body as { keys: string[] };
      const adds = keys.flatMap((key) => {
        const known = h.adds.get(key);
        if (!known) return [];
        const there = known.answer.bottleIds.every((b) => h.bottles.some((one) => one.id === b));
        return [{ key, result: there ? { ...known.answer, replayed: true } : null }];
      });
      return jsonResponse(200, { adds });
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
    if (method === "POST" && path === "/import/wijnkelder") {
      const { backup, dryRun, scoreScale, language, idempotencyKey, again } = body as ImportRequest;
      const whole = planWijnkelderImport(backup, { scoreScale, language });
      const plan = h.imports ? whole : withoutExtras(whole);
      const file = JSON.stringify(backup);
      const tell = ({ file: _, by, ...kept }: FakeImport) => ({ ...kept, mine: by === userId });
      const before = h.imports?.findLast((i) => i.file === file) ?? null;
      const once = (replayed: boolean) =>
        h.imports ? { once: { earlier: before && !replayed ? tell(before) : null, replayed } } : {};
      if (dryRun)
        return jsonResponse(200, {
          committed: false,
          report: plan.report,
          written: null,
          ...once(false),
        });
      const same = h.imports?.find((i) => i.key === idempotencyKey);
      if (same)
        return jsonResponse(200, {
          committed: true,
          report: plan.report,
          written: { ...same.counts, tastingsSkipped: false },
          ...once(true),
        });
      if (before && before.key !== again) return error(409, "CONFLICT", IMPORTED_BEFORE);
      const wineIds = new Map<string, string>();
      for (const wine of plan.wines) {
        const known = h.wines.find((w) => w.producer === wine.producer && w.name === wine.name);
        const { producer, name, type, countryCode, region } = wine;
        const kept = known ?? { id: id("wine"), producer, name, type, countryCode, region };
        if (!known) h.wines.push(kept);
        wineIds.set(wine.key, kept.id);
      }
      const unitIds = new Map<string, string>();
      for (const { key, label, kind, rows, cols } of plan.units) {
        const unit = { id: id("unit"), label, kind, rows, cols };
        h.units.push(unit);
        unitIds.set(key, unit.id);
      }
      for (const bottle of plan.bottles)
        h.bottles.push({
          id: id("bottle"),
          wineId: wineIds.get(bottle.wineKey)!,
          year: bottle.year,
          imageId: null,
          locationId: bottle.unitKey ? unitIds.get(bottle.unitKey)! : null,
          row: bottle.row,
          col: bottle.col,
          status: bottle.status,
          openedAt: bottle.openedAt,
        });
      const { counts } = plan.report;
      const written = {
        units: counts.units,
        wines: counts.wines,
        bottles: counts.bottlesInCellar,
        opened: counts.bottlesOpened,
        tastings: counts.tastings,
        favorites: counts.favorites,
        wishes: plan.wishes.length,
        values: plan.values.length,
      };
      h.imports?.push({
        key: idempotencyKey ?? id("import"),
        file,
        by: userId,
        at: "2027-01-10T12:00:00.000Z",
        counts: written,
      });
      return jsonResponse(200, {
        committed: true,
        report: plan.report,
        written: { ...written, tastingsSkipped: false },
        ...once(false),
      });
    }
    if (method === "GET" && path === "/import/wijnkelder") {
      const kept = h.imports?.find((i) => i.key === query.get("key"));
      if (!kept)
        return jsonResponse(200, { state: h.imports ? "unknown" : "unavailable", import: null });
      const { key, at, counts, by } = kept;
      return jsonResponse(200, {
        state: "done",
        import: { key, at, counts, mine: by === userId },
      });
    }

    const move = /^\/bottles\/([^/]+)$/.exec(path);
    if (method === "PATCH" && move) {
      const bottle = h.bottles.find((b) => b.id === decodeURIComponent(move[1]!));
      if (!bottle) return error(404, "NOT_FOUND");
      const { action, to, from, year, reason } = body as {
        from?: "unplaced";
        action: "move" | "open" | "remove" | "restore" | "setYear";
        reason?: "removed" | "gifted";
        year: number | null;
        to: { locationId: string | null; row: number | null; col: number | null };
      };
      const previous = { locationId: bottle.locationId, row: bottle.row, col: bottle.col };
      const view = () => ({ bottle: bottleView(h, bottle), previous });
      if (action === "open") {
        if (!inCellar(bottle))
          return error(409, "CONFLICT", "That bottle has already been opened.");
        Object.assign(bottle, { status: "opened", openedAt: "2026-12-22T19:00:00Z" });
        return jsonResponse(200, view());
      }
      if (action === "remove") {
        if (!inCellar(bottle))
          return error(409, "CONFLICT", "That bottle is no longer in the cellar.");
        bottle.status = reason === "gifted" ? "gifted" : "removed";
        return jsonResponse(200, view());
      }
      if (action === "setYear") {
        if (!inCellar(bottle))
          return error(409, "CONFLICT", "That bottle is no longer in the cellar.");
        bottle.year = year;
        return jsonResponse(200, { ...view(), vintageId: vintageOf(bottle) });
      }
      if (action === "restore") {
        if (inCellar(bottle)) return jsonResponse(200, view()); // a second Undo is harmless
        const free = !h.bottles.some(
          (b) =>
            inCellar(b) && b.locationId === to.locationId && b.row === to.row && b.col === to.col,
        );
        Object.assign(
          bottle,
          { status: "in_cellar", openedAt: null },
          free ? to : { locationId: null, row: null, col: null },
        );
        return jsonResponse(200, view());
      }
      if (bottle.locationId === to.locationId && bottle.row === to.row && bottle.col === to.col)
        return jsonResponse(200, view());
      if (from === "unplaced" && bottle.locationId !== null)
        return error(
          409,
          "CONFLICT",
          "That bottle was moved by someone else. Nothing was changed.",
        );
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
    const sentAware = headers["x-cellr-ai-consent"] === "1";
    const person = headers[CLIENT_PERSON_HEADER] ?? null;
    const expected = headers[CLIENT_HOUSEHOLD_HEADER] ?? null;
    const body =
      typeof init.body === "string" && headers["content-type"] === "application/json"
        ? (JSON.parse(init.body) as unknown)
        : init.body instanceof Uint8Array &&
            headers["content-type"]?.startsWith("multipart/form-data")
          ? await readUpload(init.body, headers)
          : init.body;
    requests.push({ method, path, authorization, person, household: expected, body });

    const token = /^Bearer (.+)$/.exec(authorization ?? "")?.[1];
    const userId = token ? tokens.get(token) : undefined;
    if (!userId) return error(401, "UNAUTHENTICATED");
    // The central person check (H5): a request made for someone else than the session's user is refused before
    // anything is done.
    if (person !== null && person !== userId)
      return error(409, "PERSON_CHANGED", OTHER_PERSON_MESSAGE);
    // Then the household check (R-NAT-7, clientPreconditions): a write meant for another household than the active
    // one, or for one when none is active, is refused before anything is done.
    if (expected !== null && expected !== activeOf(userId))
      return error(409, "HOUSEHOLD_CHANGED", ERROR_MESSAGES.HOUSEHOLD_CHANGED);
    aware = sentAware; // read by the route below, before anything is awaited
    const forPerson = personRoute(userId, method, path, body);
    if (forPerson) return forPerson;
    const forFriends = friends.route(userId, method, path, body, url.searchParams);
    if (forFriends) return forFriends;
    const active = activeOf(userId);
    if (!active) return error(404, "NOT_FOUND", "Create or join a household first.");
    return route(households.get(active)!, userId, method, path, body, url.searchParams);
  };

  return {
    fetch,
    requests,
    household,
    friends,
    tastes,
    /** Switches AI consent on (#294): see `consentOn`. */
    askConsent() {
      consentOn = true;
    },
    /** Each account's language, and `set` to change one as the website would. */
    locales,
    /** Somebody who finished onboarding: with a name. */
    named: (userId: string, name: string) => void names.set(userId, name),
    /** The database's consent generation; null: no choice can be recorded yet. */
    setConsentGeneration(generation: string | null) {
      consentGeneration = generation;
    },
    /** The person's wine consent record, as stored; set it to arrange a test. */
    consentOf: (userId: string) => consents.get(userId) ?? null,
    setConsent(userId: string, record: AiConsentRecord | null) {
      if (record) consents.set(userId, record);
      else consents.delete(userId);
    },
    /** Every scan refused for consent, by person. */
    consentRefusals,
    aiCalls,
    /** Puts a person in a household, signed in with these access tokens; it becomes their active one. */
    member(userId: string, h: FakeHousehold, ...accessTokens: string[]) {
      join(userId, h.id);
      members.set(userId, h.id);
      for (const t of accessTokens) tokens.set(t, userId);
    },
    /**
     * Another of the person's households becomes the active one on the server alone (a switch on the web or on
     * another device): the app hears of it only from its next `GET /me`.
     */
    switchElsewhere(userId: string, h: FakeHousehold) {
      join(userId, h.id);
      members.set(userId, h.id);
    },
    /** A person signed in with these access tokens, in no household yet (onboarding). */
    person(userId: string, ...accessTokens: string[]) {
      for (const t of accessTokens) tokens.set(t, userId);
    },
    /** Puts a person in one more household, with that role there, without making it their active one. */
    belongTo(userId: string, h: FakeHousehold, role?: "owner" | "member") {
      const mine = belongs.get(userId) ?? new Set<string>();
      mine.add(h.id);
      belongs.set(userId, mine);
      if (role) roles.set(`${userId}@${h.id}`, role);
    },
    /** An invite code for a household: 12 hex characters, as `create_invite` makes them. */
    invite(h: FakeHousehold, options: { maxUses?: number; uses?: number; expired?: boolean } = {}) {
      const code = (next++).toString(16).padStart(12, "a");
      invites.set(code, {
        householdId: h.id,
        uses: options.uses ?? 0,
        maxUses: options.maxUses ?? 5,
        expired: options.expired ?? false,
      });
      return code;
    },
    /** The households the server holds, by name: to count them. */
    householdsNamed: (name: string) => [...households.values()].filter((h) => h.name === name),
    /** The person's role in their households (or in one): an owner unless set otherwise. */
    role(userId: string, role: "owner" | "member", h?: FakeHousehold) {
      roles.set(h ? `${userId}@${h.id}` : userId, role);
    },
    /** The person's e-mail address, which `DELETE /me` asks for. */
    email(userId: string, address: string) {
      emails.set(userId, address);
    },
    /** The person's profile photo, as the API names it. */
    avatar(userId: string, path: string) {
      avatars.set(userId, path);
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
