import { AI_CONSENT_VERSIONS, aiConsentViews } from "@cellr/domain";
import { wineConsentOf } from "../api/consent";
import { describe, expect, it } from "vitest";
import { cellarOf, meOf, pageOf, placed, racksOf } from "../test/fake-copy";
import {
  buildCopy,
  COPY_FORMAT,
  COPY_MAX_AGE_MS,
  COPY_MAX_BYTES,
  COPY_MAX_WINES,
  copyEntries,
  copyFrom,
  parseCopy,
  serializeCopy,
  utf8Length,
  withPlaces,
  type CopyParts,
  type SavedCopy,
  type SavedWine,
} from "./copy-format";

const NOW = 1_800_000_000_000;
const A = "user-a";
const H = "house-a";

const parts = (ids: string[], more: Partial<CopyParts> = {}): CopyParts => ({
  me: { at: NOW, data: meOf(A, H) },
  householdId: H,
  cellar: { at: NOW, data: cellarOf(...ids) },
  racks: { at: NOW, data: racksOf(ids.map((id, i) => placed(id, `${id}-1`, 1, i + 1))) },
  wines: new Map(
    ids.map((id, i): [string, SavedWine] => [id, { page: { at: NOW - i, data: pageOf(id) } }]),
  ),
  ...more,
});
const copyOf = (ids: string[], more: Partial<CopyParts> = {}): SavedCopy =>
  buildCopy(parts(ids, more), NOW)!;
const read = (copy: unknown, userId = A, now = NOW) => parseCopy(JSON.stringify(copy), userId, now);

describe("what is in the copy", () => {
  it("comes back as it was written, with every answer under the key its screen asks for", () => {
    const copy = copyOf(["v1", "v2"]);
    const back = parseCopy(serializeCopy(copy)!, A, NOW);
    expect(back).toEqual(copy);
    expect(copyEntries(back!).map((e) => e.key)).toEqual([
      ["me", A],
      ["cellar", A, H],
      ["racks", A, H],
      ["wine", A, H, "v1"],
      ["wine", A, H, "v2"],
    ]);
  });

  it("holds no e-mail address, photo, AI choice or other household", () => {
    const consent = aiConsentViews(
      [
        {
          purpose: "wine",
          version: AI_CONSENT_VERSIONS.wine,
          givenAt: "x",
          withdrawnAt: null,
          revision: 1,
        },
      ],
      "c0000000-0000-4000-8000-000000000001",
    );
    const me = { at: NOW, data: meOf(A, H, { aiConsent: consent }) };
    const text = serializeCopy(copyOf(["v1"], { me }))!;
    for (const never of ["example.test", "avatars", "aiConsent", "house-other", "Elsewhere"])
      expect(text).not.toContain(never);
    // so what the copy shows is never a consent to read labels in a production build
    const shown = parseCopy(text, A, NOW)!.me.data;
    expect(wineConsentOf(shown, { production: true })).toEqual({ kind: "unreadable" });
  });

  it("is not made for a household that is not the active one, or not theirs", () => {
    expect(buildCopy(parts(["v1"], { me: { at: NOW, data: meOf(A, null) } }), NOW)).toBeNull();
    const switched = meOf(A, H, { activeHouseholdId: "house-other" });
    expect(buildCopy(parts(["v1"], { me: { at: NOW, data: switched } }), NOW)).toBeNull();
  });

  it("keeps the page only of wines still in the list, and none older than the limit", () => {
    const all = parts(["v1", "v2"]);
    const gone = { ...all, cellar: { at: NOW, data: cellarOf("v2") } };
    expect(buildCopy(gone, NOW)!.wines.map((w) => w.page.data.vintageId)).toEqual(["v2"]);
    const wines = new Map(all.wines);
    wines.set("v1", { page: { at: NOW - COPY_MAX_AGE_MS - 1, data: pageOf("v1") } });
    expect(buildCopy({ ...all, wines }, NOW)!.wines.map((w) => w.page.data.vintageId)).toEqual([
      "v2",
    ]);
  });
});

describe("a wine's page held against the places fetched later", () => {
  const page = { at: NOW - 10, data: pageOf("v1", ["b1", "b2"], [1000, 3000]) };

  it("shows a moved bottle where it is now, and leaves out one that is gone, its price too", () => {
    const racks = { at: NOW, data: racksOf([placed("v1", "b1", 3, 4)]) };
    const now = withPlaces(page, racks)!;
    expect(now.bottles.map((b) => [b.id, b.row, b.col])).toEqual([["b1", 3, 4]]);
    expect(now.averagePriceCents).toBe(1000);
    const loose = withPlaces(page, {
      at: NOW,
      data: racksOf([], [placed("v1", "b1", null), placed("v1", "b2", null)]),
    })!;
    expect(loose.bottles.map((b) => [b.locationId, b.locationLabel, b.row])).toEqual([
      [null, null, null],
      [null, null, null],
    ]);
    expect(loose.averagePriceCents).toBe(2000);
  });

  it("stays the same object when nothing changed, or when the page is the newer one", () => {
    const same = racksOf([placed("v1", "b1", 1, 1), placed("v1", "b2", 1, 2)]);
    expect(withPlaces(page, { at: NOW, data: same })).toBe(page.data);
    expect(withPlaces(page, { at: NOW - 20, data: racksOf([]) })).toBe(page.data);
  });

  it("is left out when a bottle was added since: the page would be wrong", () => {
    const more = racksOf([
      placed("v1", "b1", 1, 1),
      placed("v1", "b2", 1, 2),
      placed("v1", "b3", 1, 3),
    ]);
    expect(withPlaces(page, { at: NOW, data: more })).toBeNull();
  });
});

describe("the bounds", () => {
  it("counts bytes as UTF-8", () => {
    for (const text of ["", "abc", "Été", "€", "🍷 wine"])
      expect(utf8Length(text)).toBe(new TextEncoder().encode(text).length);
  });

  it("drops the pages fetched longest ago until it fits, and is no copy when the list alone is too big", () => {
    const copy = copyOf(["v1", "v2", "v3"]);
    const whole = serializeCopy(copy)!;
    const smaller = parseCopy(serializeCopy(copy, utf8Length(whole) - 1)!, A, NOW)!;
    expect(smaller.wines.map((w) => w.page.data.vintageId)).toEqual(["v1", "v2"]);
    expect(smaller.cellar).toEqual(copy.cellar);
    expect(serializeCopy(copy, 100)).toBeNull();
  });

  it("keeps at most so many pages, and stays within its size with a very large cellar", () => {
    const ids = Array.from({ length: COPY_MAX_WINES + 20 }, (_, i) => `v${i}`);
    const copy = copyOf(ids);
    expect(copy.wines).toHaveLength(COPY_MAX_WINES);
    expect(utf8Length(serializeCopy(copy)!)).toBeLessThanOrEqual(COPY_MAX_BYTES);
  });
});

describe("a copy that may not be used is no copy, never a crash", () => {
  const copy = copyOf(["v1"]);

  it("damaged, cut off, another format, or not a copy at all", () => {
    const text = serializeCopy(copy)!;
    expect(parseCopy(text.slice(0, -20), A, NOW)).toBeNull();
    for (const bad of ["", "null", "[]", "7", '"x"', "{}"])
      expect(parseCopy(bad, A, NOW)).toBeNull();
    expect(read({ ...copy, format: COPY_FORMAT + 1 })).toBeNull();
    expect(read({ ...copy, format: COPY_FORMAT - 1 })).toBeNull();
  });

  it("a part that has not the shape the screens read", () => {
    const broken: unknown[] = [
      { ...copy, cellar: { at: NOW, data: { items: "all", bottleCount: 1 } } },
      { ...copy, cellar: { at: "today", data: copy.cellar.data } },
      { ...copy, cellar: { at: NOW, data: { items: [{ vintageId: "v1" }], bottleCount: 1 } } },
      { ...copy, racks: { at: NOW, data: { units: [{ id: "rack-1" }], unplaced: [] } } },
      { ...copy, racks: undefined },
      { ...copy, wines: [{ page: { at: NOW, data: { vintageId: "v1" } } }] },
      {
        ...copy,
        me: { at: NOW, data: { ...copy.me.data, households: [], activeHouseholdId: null } },
      },
      { ...copy, me: { at: NOW, data: { ...copy.me.data, userId: "user-b" } } },
    ];
    for (const one of broken) expect(read(one)).toBeNull();
  });

  it("someone else's", () => {
    expect(read(copy, "user-b")).toBeNull();
  });

  it("older than thirty days, or from the future", () => {
    expect(copyFrom(copyOf(["v1"], { racks: { at: NOW - 5, data: racksOf([]) } }))).toBe(NOW - 5);
    expect(read(copy, A, NOW + COPY_MAX_AGE_MS)).not.toBeNull();
    expect(read(copy, A, NOW + COPY_MAX_AGE_MS + 1)).toBeNull();
    expect(read(copy, A, NOW - 2 * 86_400_000)).toBeNull();
    // one half too old is too old
    const half = { ...copy, racks: { at: NOW - COPY_MAX_AGE_MS - 1, data: copy.racks.data } };
    expect(read(half)).toBeNull();
  });
});
