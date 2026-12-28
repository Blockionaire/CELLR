import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type {
  CellarItem,
  CellarView,
  DrinkSummary,
  Me,
  PlacedBottle,
  RackView,
  VintageDetail,
  VintageInsightView,
} from "@cellr/domain";
import type { ExtrasView } from "../api/extras";
import type { SavedWine } from "../offline/copy-format";
import { LIST, type Cipher, type CopyFiles } from "../offline/vault";

/** Stand-ins for the saved copy's files and cipher (the same AES-256-GCM, by Node), and answers to fill a copy with. */

export function fakeCopyFiles() {
  const disk = {
    files: new Map<string, Uint8Array>(),
    /** How often the list was written, and any other file. */
    writes: 0,
    pageWrites: 0,
    failing: {} as { read?: boolean; write?: boolean; delete?: boolean },
    /** The app is killed right before the next write or clean-up that this names. */
    killAt: null as ((what: string) => boolean) | null,
    /** The list's file; null only when no file at all is left. */
    get bytes(): Uint8Array | null {
      return this.files.size === 0 ? null : (this.files.get(LIST) ?? new Uint8Array());
    },
  };
  const alive = (what: string) => {
    if (disk.killAt?.(what)) throw new Error("killed");
  };
  const files: CopyFiles = {
    async read(name) {
      if (disk.failing.read) throw new Error("disk read failed");
      return disk.files.get(name) ?? null;
    },
    async write(name, bytes) {
      if (disk.failing.write) throw new Error("disk write failed");
      alive(name);
      disk.files.set(name, bytes);
      if (name === LIST) disk.writes += 1;
      else disk.pageWrites += 1;
    },
    async keepOnly(names) {
      if (disk.failing.delete) throw new Error("disk delete failed");
      alive("keepOnly");
      for (const name of [...disk.files.keys()]) if (!names.includes(name)) disk.files.delete(name);
    },
    async delete() {
      if (disk.failing.delete) throw new Error("disk delete failed");
      disk.files.clear();
    },
  };
  return { disk, files };
}

export const nodeCipher: Cipher = {
  newKey: async () => randomBytes(32).toString("base64"),
  async seal(plain, key, context) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
    cipher.setAAD(context);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return new Uint8Array(Buffer.concat([iv, body, cipher.getAuthTag()]));
  },
  async open(sealed, key, context) {
    const bytes = Buffer.from(sealed);
    const cipher = createDecipheriv(
      "aes-256-gcm",
      Buffer.from(key, "base64"),
      bytes.subarray(0, 12),
    );
    cipher.setAAD(context);
    cipher.setAuthTag(bytes.subarray(bytes.length - 16));
    return new Uint8Array(
      Buffer.concat([cipher.update(bytes.subarray(12, bytes.length - 16)), cipher.final()]),
    );
  },
};

const DRINK: DrinkSummary = {
  phase: "ready",
  from: 2025,
  until: 2032,
  urgency: 3,
  yearsUntilOpen: -1,
  yearsLeft: 5,
  position: 0.2,
  source: "estimate",
  reliable: true,
  uncertain: false,
};

export const meOf = (userId: string, householdId: string | null, more: Partial<Me> = {}): Me => ({
  userId,
  email: `${userId}@example.test`,
  displayName: "Ann",
  avatarUrl: "/api/v1/avatars/a?v=1",
  locale: "en",
  activeHouseholdId: householdId,
  households: householdId
    ? [
        { id: householdId, name: "Home", currency: "EUR", role: "owner", memberCount: 2 },
        { id: "house-other", name: "Elsewhere", currency: "EUR", role: "member", memberCount: 5 },
      ]
    : [],
  ...more,
});

export const itemOf = (id: string, count = 1): CellarItem => ({
  vintageId: id,
  wineId: `wine-${id}`,
  producer: "Château Été",
  wineName: `Wine ${id}`,
  type: "red",
  year: 2019,
  region: null,
  countryCode: "FR",
  count,
  places: ["Rack"],
  unplaced: 0,
  image: null,
  favorite: false,
  rating: null,
  drink: DRINK,
});

export const cellarOf = (...ids: string[]): CellarView => ({
  items: ids.map((id) => itemOf(id)),
  bottleCount: ids.length,
});

export const placed = (
  id: string,
  bottleId: string,
  row: number | null,
  col = 1,
): PlacedBottle => ({
  bottleId,
  vintageId: id,
  producer: "Château Été",
  wineName: `Wine ${id}`,
  type: "red",
  year: 2019,
  region: null,
  countryCode: "FR",
  row,
  col: row === null ? null : col,
  image: null,
});

export const racksOf = (bottles: PlacedBottle[], unplaced: PlacedBottle[] = []): RackView => ({
  units: [
    {
      id: "rack-1",
      label: "Rack",
      kind: "rack",
      rows: 4,
      cols: 4,
      capacity: 16,
      used: bottles.length,
      free: 16 - bottles.length,
      bottles,
    },
  ],
  unplaced,
});

export const pageOf = (
  id: string,
  bottleIds: string[] = [`${id}-1`],
  prices: number[] = [],
): VintageDetail => ({
  vintageId: id,
  drink: DRINK,
  wine: {
    id: `wine-${id}`,
    producer: "Château Été",
    name: `Wine ${id}`,
    type: "red",
    countryCode: "FR",
    region: null,
    appellation: null,
    favorite: false,
  },
  year: 2019,
  image: null,
  backImage: null,
  bottles: bottleIds.map((bottleId, i) => ({
    id: bottleId,
    status: "in_cellar",
    locationId: "rack-1",
    locationLabel: "Rack",
    row: 1,
    col: i + 1,
    priceCents: prices[i] ?? null,
    currency: prices[i] === undefined ? null : "EUR",
    purchasedAt: null,
    addedAt: "2026-01-01T00:00:00Z",
    openedAt: null,
  })),
  opened: [],
  tastings: [],
  averagePriceCents: prices.length
    ? Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)
    : null,
  currency: prices.length ? "EUR" : null,
});

/** A wine's whole page with every text about as long as a real one: a full profile, a value, two tastings, gifts. */
export function fullPage(id: string, at: number): Required<SavedWine> {
  const text = (length: number) =>
    "Zwarte kers, ceder, tabak; één slok és nog één. ".repeat(20).slice(0, length);
  const data = pageOf(id, [`${id}-1`, `${id}-2`, `${id}-3`], [2500, 2500, 2750]);
  data.tastings = ["t1", "t2"].map((t) => ({
    id: `${id}-${t}`,
    vintageId: id,
    bottleId: null,
    userId: "",
    userName: "Ben",
    score: 8.5,
    descriptors: ["fruity", "oaky", "complex"],
    note: text(160),
    tastedAt: "2026-12-01T20:00:00Z",
    mine: false,
  }));
  const range = { lowCents: 2400, highCents: 3900, currency: "EUR" };
  const insight = {
    ready: true,
    myValueCents: null,
    insight: {
      model: "a-model",
      generatedAt: "2026-12-01T20:00:00Z",
      output: {
        summary: text(420),
        style: text(90),
        grapes: ["Cabernet Sauvignon", "Merlot", "Cabernet Franc"],
        tasting: text(300),
        serving: { minC: 16, maxC: 18 },
        decantMinutes: 60,
        abvPercent: 13.5,
        drinkWindow: { from: 2025, until: 2035 },
        pairings: Array.from({ length: 5 }, () => text(45)),
        aging: text(220),
        structure: { body: 4, tannin: 4, sweetness: 1, acidity: 3 },
        flavors: Array.from({ length: 4 }, () => ({
          group: "black_fruit",
          notes: ["cassis", "blackberry", "cedar", "graphite"],
        })),
        pairingKinds: ["beef", "lamb", "cheese"],
        version: 3,
        value: null,
        confidence: "high",
        evidence: "this_wine",
        researched: true,
        sources: [],
      },
    },
    valuation: {
      ...range,
      basis: "",
      confidence: "medium",
      at: "2026-12-01T20:00:00Z",
      sources: Array.from({ length: 4 }, (_, i) => ({
        name: "",
        url: `https://site-${i}.invalid/`,
      })),
    },
  } as unknown as VintageInsightView;
  const items = data.bottles.map((b) => ({
    bottleId: b.id,
    source: "gift",
    giftFrom: "Oma",
    occasion: null,
  }));
  return {
    page: { at, data },
    insight: { at, data: insight },
    extras: { at, data: { ready: true, items } as unknown as ExtrasView },
  };
}

/** The longest time `work` goes on without a pause, of the best of three: another program may hold up one of them. */
export async function longestStretch(
  work: (pause: () => Promise<void>) => Promise<unknown>,
): Promise<number> {
  const runs: number[] = [];
  for (let run = 0; run < 3; run += 1) {
    let since = performance.now();
    let most = 0;
    const lap = () => {
      most = Math.max(most, performance.now() - since);
    };
    await work(async () => {
      lap();
      await new Promise((resolve) => setTimeout(resolve, 0));
      since = performance.now();
    });
    lap();
    runs.push(most);
  }
  return Math.min(...runs);
}
