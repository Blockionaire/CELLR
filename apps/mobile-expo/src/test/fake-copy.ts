import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type {
  CellarItem,
  CellarView,
  DrinkSummary,
  Me,
  PlacedBottle,
  RackView,
  VintageDetail,
} from "@cellr/domain";
import type { Cipher, CopyFile } from "../offline/vault";

/** Stand-ins for the saved copy's file and cipher (the same AES-256-GCM, by Node), and answers to fill a copy with. */

export function fakeCopyFile() {
  const disk: {
    bytes: Uint8Array | null;
    writes: number;
    failing: { read?: boolean; write?: boolean; delete?: boolean };
  } = {
    bytes: null,
    writes: 0,
    failing: {},
  };
  const file: CopyFile = {
    async read() {
      if (disk.failing.read) throw new Error("disk read failed");
      return disk.bytes;
    },
    async write(bytes) {
      if (disk.failing.write) throw new Error("disk write failed");
      disk.bytes = bytes;
      disk.writes += 1;
    },
    async delete() {
      if (disk.failing.delete) throw new Error("disk delete failed");
      disk.bytes = null;
    },
  };
  return { disk, file };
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
