import { describe, expect, it } from "vitest";
import {
  BOTTLE_PHOTO_POINTS,
  BOTTLE_PHOTO_REFUSALS,
  bottlePhotoRefusal,
  BottlePhotoDetailSchema,
  BottlePhotoFieldsSchema,
  BottlePhotoRetentionReportSchema,
  BottlePhotoRowSchema,
  contributionView,
  BottlePhotoReviewSchema,
  cleanBottleArt,
  parseBottlePhotoFilter,
  parsePhotoRoles,
  parsePhotoStage,
  photoStage,
  sanitizePng,
} from "./bottle-library";

const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const chunk = (type: string, data: number[]) => [
  ...u32(data.length),
  ...type.split("").map((c) => c.charCodeAt(0)),
  ...data,
  0,
  0,
  0,
  0, // CRC (not checked: the structure is what matters here)
];
/** A small, well-formed PNG of the given size, with a text chunk that must not survive. */
function png(w: number, h: number, extra: number[][] = []): Uint8Array {
  return Uint8Array.from([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk("IHDR", [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
    ...chunk("tEXt", [..."Author\0Somebody".split("").map((c) => c.charCodeAt(0))]),
    ...extra.flat(),
    ...chunk("IDAT", [1, 2, 3, 4]),
    ...chunk("IEND", []),
  ]);
}

describe("a finished 2D bottle picture", () => {
  it("is a PNG kept without its text chunks, with its size", () => {
    const r = cleanBottleArt(png(600, 1800));
    expect(r).toMatchObject({ ok: true, width: 600, height: 1800, type: "image/png" });
    if (!r.ok) throw new Error();
    expect(new TextDecoder().decode(r.bytes)).not.toContain("Somebody");
    expect(new TextDecoder().decode(r.bytes)).toContain("IDAT");
  });

  it("refuses what is not a picture, a broken file, too small or too large", () => {
    expect(cleanBottleArt(new TextEncoder().encode("<svg/>"))).toMatchObject({
      ok: false,
      reason: "not-image",
    });
    expect(sanitizePng(png(600, 1800).slice(0, 40), 1e6)).toMatchObject({ ok: false });
    expect(cleanBottleArt(png(100, 150))).toMatchObject({ ok: false, reason: "unsupported" });
    expect(cleanBottleArt(png(5000, 5000))).toMatchObject({ ok: false, reason: "too-big" });
    expect(sanitizePng(png(600, 1800), 20)).toMatchObject({ ok: false, reason: "too-big" });
  });

  it("a PNG without picture data is broken", () => {
    const noData = Uint8Array.from([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...chunk("IHDR", [...u32(600), ...u32(1800), 8, 6, 0, 0, 0]),
      ...chunk("IEND", []),
    ]);
    expect(sanitizePng(noData, 1e6)).toMatchObject({ ok: false, reason: "corrupt" });
  });
});

describe("sending a bottle photo", () => {
  it("needs the explicit yes", () => {
    const vintageId = "8b1f4c2e-3d5a-4e6f-9a7b-1c2d3e4f5a6b";
    expect(BottlePhotoFieldsSchema.safeParse({ vintageId, consent: "true" }).success).toBe(true);
    expect(BottlePhotoFieldsSchema.safeParse({ vintageId, consent: "false" }).success).toBe(false);
    expect(BottlePhotoFieldsSchema.safeParse({ vintageId }).success).toBe(false);
  });
});

describe("the admin's review", () => {
  it("reads a status filter safely and an empty target as none", () => {
    expect(parseBottlePhotoFilter("used")).toBe("used");
    expect(parseBottlePhotoFilter("drop table")).toBe("pending");
    expect(
      BottlePhotoReviewSchema.parse({ status: "approved", canonicalWineId: "", note: " ok " }),
    ).toEqual({ status: "approved", canonicalWineId: null, note: "ok" });
  });
});

describe("where a person stands with a wine's bottle photos", () => {
  const st = (status: "eligible" | "submitted" | "rejected" | "published", points = 0) => ({
    wineId: "00000000-0000-4000-8000-000000000001",
    status,
    points,
  });

  it("eligible and never rewarded: ask, promise the one-time reward, and may be invited", () => {
    expect(contributionView(st("eligible"))).toEqual({
      show: "ask",
      reward: BOTTLE_PHOTO_POINTS,
      earned: 0,
      invite: true,
    });
  });

  it("submitted: a quiet thank-you with the points actually earned, never another request", () => {
    expect(contributionView(st("submitted", 10))).toEqual({
      show: "received",
      reward: null,
      earned: 10,
      invite: false,
    });
    expect(contributionView(st("submitted", 0))).toMatchObject({ show: "received", earned: 0 });
  });

  it("rejected: new photos are welcome, but no second reward is promised and nobody is invited", () => {
    expect(contributionView(st("rejected", 10))).toEqual({
      show: "again",
      reward: null,
      earned: 10,
      invite: false,
    });
  });

  it("an eligible wine already rewarded (an older contribution) asks without promising points, and does not invite", () => {
    expect(contributionView(st("eligible", 10))).toMatchObject({ reward: null, invite: false });
  });

  it("published: nothing to ask", () => {
    expect(contributionView(st("published"))).toMatchObject({ show: "none", invite: false });
  });

  it("unknown (the database step not taken yet): ask as before, promising no number, inviting nobody", () => {
    expect(contributionView(null)).toEqual({ show: "ask", reward: null, earned: 0, invite: false });
  });
});

describe("the admin's bottle-photo rows: one contract with the database", () => {
  // The same list is checked against what admin_bottle_photos returns, in
  // supabase/tests/99_bottle_library_repair.test.sql. Production once returned rows without householdId and household
  // (an applied migration had been edited afterwards), and the admin page failed on this schema.
  const ROW_KEYS = [
    "artId",
    "canonicalName",
    "canonicalWineId",
    "consentAt",
    "createdAt",
    "height",
    "household",
    "householdId",
    "id",
    "note",
    "producer",
    "reviewedAt",
    "rewardAt",
    "rewardPoints",
    "sourceCanonical",
    "sourceWineId",
    "status",
    "submitter",
    "type",
    "userId",
    "width",
    "wine",
    "year",
  ];

  it("requires exactly the keys the database function returns", () => {
    expect(Object.keys(BottlePhotoRowSchema.shape).sort()).toEqual(ROW_KEYS);
  });

  it("a row without the household keys (the production failure) is refused, not silently accepted", () => {
    const row = {
      id: "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b",
      status: "pending",
      createdAt: "2026-11-01T15:00:00Z",
      userId: "7a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
      submitter: "Joost",
      producer: "Château X",
      wine: "Grand Vin",
      type: "red",
      year: 2018,
      sourceWineId: null,
      sourceCanonical: true,
      canonicalWineId: null,
      canonicalName: null,
      consentAt: "2026-11-01T15:00:00Z",
      rewardPoints: 10,
      rewardAt: "2026-11-01T15:00:00Z",
      width: 1200,
      height: 1600,
      artId: null,
      note: null,
      reviewedAt: null,
    };
    const failed = BottlePhotoRowSchema.safeParse(row);
    expect(failed.success).toBe(false);
    expect(failed.error?.issues.map((i) => i.path.join("."))).toEqual(["householdId", "household"]);
    expect(
      BottlePhotoRowSchema.safeParse({ ...row, householdId: null, household: null }).success,
    ).toBe(true);
  });
});

describe("the bottle-photo workflow stage (Sprint U)", () => {
  const none = { published: false, draft: false };
  it("follows the review status for pending and rejected photos", () => {
    expect(photoStage("pending", { published: true, draft: true })).toBe("pending");
    expect(photoStage("rejected", { published: true, draft: false })).toBe("rejected");
  });
  it("for a used photo, follows the wine's current artwork, not its history", () => {
    expect(photoStage("used", { published: true, draft: false })).toBe("published");
    // publish → unpublish: the picture waits again as a draft
    expect(photoStage("used", { published: false, draft: true })).toBe("draft");
    // publish → remove: nothing is published, artwork is needed again
    expect(photoStage("used", none)).toBe("artwork_needed");
    // its artwork is live, a replacement draft waits: the contribution itself stays published
    expect(photoStage("used", { published: true, draft: true })).toBe("published");
  });
  it("for an approved photo, follows the wine's artwork: needed, then draft, then published", () => {
    expect(photoStage("approved", none)).toBe("artwork_needed");
    expect(photoStage("approved", { published: false, draft: true })).toBe("draft");
    expect(photoStage("approved", { published: true, draft: false })).toBe("published");
    // a replacement waiting is still a step to take
    expect(photoStage("approved", { published: true, draft: true })).toBe("draft");
  });
  it("reads known stages only", () => {
    expect(parsePhotoStage("artwork_needed")).toBe("artwork_needed");
    expect(parsePhotoStage("all")).toBe("all");
    expect(parsePhotoStage("approved")).toBeNull();
  });
});

describe("the roles sent with a contribution's photos", () => {
  it("no roles at all is an older app: nothing is stored, nothing is refused", () => {
    expect(parsePhotoRoles([], 1)).toBeNull();
    expect(parsePhotoRoles([], 3)).toBeNull();
  });
  it("accepts one role per photo with exactly one front, in any order", () => {
    expect(parsePhotoRoles(["front"], 1)).toEqual(["front"]);
    expect(parsePhotoRoles(["front", "extra"], 2)).toEqual(["front", "extra"]);
    expect(parsePhotoRoles(["back", "front", "extra"], 3)).toEqual(["back", "front", "extra"]);
  });
  it("refuses roles for some photos only, a role twice, no front, and words that are not roles", () => {
    expect(parsePhotoRoles(["front"], 2)).toBe("invalid");
    expect(parsePhotoRoles(["front", "back", "extra"], 2)).toBe("invalid");
    expect(parsePhotoRoles(["front", "front"], 2)).toBe("invalid");
    expect(parsePhotoRoles(["back", "extra"], 2)).toBe("invalid");
    expect(parsePhotoRoles(["back"], 1)).toBe("invalid");
    expect(parsePhotoRoles(["front", "side"], 2)).toBe("invalid");
    expect(parsePhotoRoles(["front", null], 2)).toBe("invalid");
  });
});

describe("the admin's view of one contribution, before and after 20261211000061", () => {
  const row = {
    id: "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b",
    status: "pending",
    createdAt: "2026-11-01T15:00:00Z",
    userId: "7a2b3c4d-5e6f-4a8b-9c0d-1e2f3a4b5c6d",
    submitter: "Joost",
    householdId: null,
    household: null,
    producer: "Château X",
    wine: "Grand Vin",
    type: "red",
    year: 2018,
    sourceWineId: null,
    sourceCanonical: true,
    canonicalWineId: null,
    canonicalName: null,
    consentAt: "2026-11-01T15:00:00Z",
    rewardPoints: 10,
    rewardAt: "2026-11-01T15:00:00Z",
    width: 1200,
    height: 1600,
    artId: null,
    note: null,
    reviewedAt: null,
    photoPath: "u/a.jpg",
    related: [],
  };
  it("reads what the earlier database function returns: photos by position, no role, no duplicates", () => {
    const parsed = BottlePhotoDetailSchema.parse({
      ...row,
      photos: [{ position: 1, width: 1200, height: 1600 }],
    });
    expect(parsed.photos[0]).toEqual({ position: 1, width: 1200, height: 1600, duplicates: 0 });
    expect(parsed.photosPurgedAt ?? null).toBeNull();
  });
  it("reads roles, the duplicate count and the purge mark of the new one", () => {
    const parsed = BottlePhotoDetailSchema.parse({
      ...row,
      photosPurgedAt: null,
      photos: [
        {
          position: 1,
          width: 1200,
          height: 1600,
          role: "front",
          duplicates: 2,
          duplicateOf: row.userId,
        },
        { position: 2, width: 1200, height: 1600, role: null, duplicates: 0, duplicateOf: null },
      ],
    });
    expect(parsed.photos.map((p) => [p.role ?? null, p.duplicates])).toEqual([
      ["front", 2],
      [null, 0],
    ]);
    expect(
      BottlePhotoDetailSchema.safeParse({
        ...row,
        photos: [{ position: 1, width: 1, height: 1, role: "side" }],
      }).success,
    ).toBe(false);
  });
});

describe("the retention report", () => {
  it("reads the database's answer, with periods that are not set", () => {
    const counts = { rejected: 0, published: 0, photos: 0 };
    expect(
      BottlePhotoRetentionReportSchema.parse({
        configured: { rejectedDays: null, publishedDays: null },
        due: counts,
        preview: { rejected: 2, published: 1, photos: 5 },
      }).preview.photos,
    ).toBe(5);
    expect(
      BottlePhotoRetentionReportSchema.safeParse({ configured: {}, due: counts }).success,
    ).toBe(false);
  });
});

describe("refusals with their own sentence", () => {
  it("recognises each sentence the server sends, and nothing else", () => {
    for (const [key, sentence] of Object.entries(BOTTLE_PHOTO_REFUSALS))
      expect(bottlePhotoRefusal(sentence)).toBe(key);
    expect(bottlePhotoRefusal("You already sent photos of this wine. Thank you!")).toBeNull();
    expect(bottlePhotoRefusal(undefined)).toBeNull();
  });
  it("never tells the sender that someone else sent the same photo", () => {
    expect(Object.values(BOTTLE_PHOTO_REFUSALS).join(" ")).not.toMatch(
      /someone|another person|other people/i,
    );
  });
});
