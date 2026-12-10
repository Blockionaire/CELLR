import { describe, expect, it, vi } from "vitest";
import type { ActionSpec, Guard } from "@/server/privacy-ledger/ledger";

vi.mock("server-only", () => ({}));
const logError = vi.fn();
vi.mock("@/server/log", () => ({ logError }));

const { contentHash, createBottleLibraryService } = await import("./service");
const { BOTTLE_PHOTO_REFUSALS, DomainError } = await import("@cellr/domain");
type Repo = Parameters<typeof createBottleLibraryService>[0]["repo"];

/**
 * A tiny but well-formed JPEG of the given size: what the browser would send. `seed` is a byte of its picture data,
 * so two photos of the same size are still two different photos.
 */
function jpeg(w: number, h: number, seed = 0x12): Uint8Array {
  const segment = (marker: number, data: number[]) => [
    0xff,
    marker,
    (data.length + 2) >> 8,
    (data.length + 2) & 0xff,
    ...data,
  ];
  return Uint8Array.from(
    [
      [0xff, 0xd8],
      segment(0xe1, [0x45, 0x78, 0x69, 0x66, 0, 0, 1, 2, 3]), // EXIF: must not be kept
      segment(0xc0, [8, h >> 8, h & 0xff, w >> 8, w & 0xff, 3, 1, 0x22, 0, 2, 0x11, 0, 3, 0x11, 0]),
      segment(0xdb, new Array(65).fill(1)),
      [0xff, 0xda, 0, 12, 3, 1, 0, 2, 0x11, 3, 0x11, 0, 63, 0],
      [seed, 0x34, 0xff, 0xd9],
    ].flat(),
  );
}

const VINTAGE = "8b1f4c2e-3d5a-4e6f-9a7b-1c2d3e4f5a6b";

function fake(
  options: {
    failSubmit?: boolean;
    stored?: boolean;
    failPoints?: boolean;
    storeLimit?: number;
    /** Like the database since Sprint T: a second contribution for a wine with an active one is refused. */
    oneActive?: boolean;
    failStatus?: boolean;
    /** What `bottle_photo_status` says for every wine (default: eligible). */
    status?: "eligible" | "submitted" | "rejected" | "published";
    /** My active contribution per wine; null = the database step is not taken; "fail" = it cannot be read. */
    active?: Record<string, { id: string; points: number; withdrawable: boolean }> | null | "fail";
    /** What withdrawing answers. */
    withdraw?: { points: number; paths: string[] } | "missing" | "refused";
    failRemove?: boolean;
    /** The privacy ledger's guard and the person's own contributions (review run 14, M-4). */
    guard?: Guard;
    mine?: (id: string) => Promise<ActionSpec[]>;
  } = {},
) {
  const state = {
    stored: new Map<string, Uint8Array>(),
    removed: [] as string[],
    rewarded: new Set<string>(),
    points: 0,
    submits: 0,
    recorded: [] as string[][],
    photos: [] as Parameters<Repo["submit"]>[0]["photos"][],
    withdrawn: [] as string[],
  };
  const repo: Repo = {
    async submit({ vintageId, consent, photos }) {
      if (options.failSubmit) throw new Error("db down");
      if (!consent) throw new Error("consent_required");
      if (options.oneActive && state.rewarded.has(vintageId))
        throw new DomainError("CONFLICT", "You already sent photos of this wine. Thank you!");
      state.submits++;
      state.recorded.push(photos.map((p) => p.path));
      state.photos.push(photos);
      const first = !state.rewarded.has(vintageId);
      state.rewarded.add(vintageId);
      if (first) state.points += 10;
      return { id: `s${state.submits}`, points: first ? 10 : 0 };
    },
    points: async () => {
      if (options.failPoints) throw new Error("points read failed");
      return state.points;
    },
    art: async () => new Map(),
    artFile: async () => null,
    status: async (ids) => {
      if (options.failStatus) throw new Error("db down");
      return ids.map((wineId) => ({ wineId, status: options.status ?? "eligible", points: 0 }));
    },
    active: async () => {
      if (options.active === "fail") throw new Error("db down");
      if (options.active === null) return null;
      return new Map(
        Object.entries(options.active ?? {}).map(([wine, a]) => [
          wine,
          { ...a, sentAt: "2026-12-01T10:00:00Z" },
        ]),
      );
    },
    withdraw: async (id) => {
      if (options.withdraw === "missing") return "missing";
      if (options.withdraw === "refused" || !options.withdraw) throw new DomainError("NOT_FOUND");
      state.withdrawn.push(id);
      state.points -= options.withdraw.points;
      return { id, ...options.withdraw };
    },
    invite: async () => {
      if (options.failStatus) throw new Error("db down");
      return null;
    },
    dismissInvite: async () => {},
  };
  const service = createBottleLibraryService({
    repo,
    store: async (bytes) => {
      if (options.stored === false) return null;
      if (options.storeLimit !== undefined && state.stored.size >= options.storeLimit) return null;
      const path = `me/${state.stored.size}.jpg`;
      state.stored.set(path, bytes);
      return path;
    },
    remove: async (paths) => {
      if (options.failRemove) throw new Error("storage down");
      state.removed.push(...paths);
    },
    ...(options.guard ? { guard: options.guard } : {}),
    ...(options.mine ? { mine: options.mine } : {}),
  });
  return { service, state };
}

describe("sending a bottle photo", () => {
  it("keeps a clean photo (no EXIF), and the first one of a wine earns points", async () => {
    const { service, state } = fake();
    const first = await service.submit(VINTAGE, true, jpeg(1200, 1600));
    expect(first).toEqual({ id: "s1", points: 10, total: 10 });
    const kept = [...state.stored.values()][0]!;
    expect(new TextDecoder("latin1").decode(kept)).not.toContain("Exif");
  });

  it("a second photo of the same wine is welcome but earns nothing", async () => {
    const { service } = fake();
    await service.submit(VINTAGE, true, jpeg(1200, 1600));
    expect(await service.submit(VINTAGE, true, jpeg(1200, 1600, 0x13))).toEqual({
      id: "s2",
      points: 0,
      total: 10,
    });
  });

  it("without consent nothing is stored or recorded", async () => {
    const { service, state } = fake();
    await expect(service.submit(VINTAGE, false, jpeg(1200, 1600))).rejects.toMatchObject({
      code: "VALIDATION",
    });
    expect(state.stored.size).toBe(0);
    expect(state.submits).toBe(0);
  });

  it("refuses what is not a photo, or too small a one", async () => {
    const { service, state } = fake();
    await expect(
      service.submit(VINTAGE, true, new TextEncoder().encode("<svg/>")),
    ).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
    await expect(service.submit(VINTAGE, true, jpeg(200, 300))).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
    });
    expect(state.stored.size).toBe(0);
  });

  it("when it cannot be recorded, the stored file goes again", async () => {
    const { service, state } = fake({ failSubmit: true });
    await expect(service.submit(VINTAGE, true, jpeg(1200, 1600))).rejects.toThrow();
    expect(state.removed).toEqual(["me/0.jpg"]);
  });

  it("a points total that can't be read never takes away a photo that was recorded", async () => {
    const { service, state } = fake({ failPoints: true });
    const sent = await service.submit(VINTAGE, true, jpeg(1200, 1600));
    expect(sent).toEqual({ id: "s1", points: 10, total: null });
    expect(state.removed).toEqual([]);
    expect(state.stored.size).toBe(1);
  });

  it("says so kindly when this deployment cannot keep photos", async () => {
    const { service } = fake({ stored: false });
    await expect(service.submit(VINTAGE, true, jpeg(1200, 1600))).rejects.toMatchObject({
      code: "INTERNAL",
    });
  });
});

describe("a contribution of several photos", () => {
  it("up to three photos make one contribution, rewarded once", async () => {
    const { service, state } = fake();
    const sent = await service.submit(VINTAGE, true, [
      jpeg(1200, 1600),
      jpeg(1600, 1200),
      jpeg(900, 1200),
    ]);
    expect(sent).toEqual({ id: "s1", points: 10, total: 10 });
    expect(state.recorded).toEqual([["me/0.jpg", "me/1.jpg", "me/2.jpg"]]);
  });

  it("none, or more than three, is refused before anything is stored", async () => {
    const { service, state } = fake();
    await expect(service.submit(VINTAGE, true, [])).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      service.submit(
        VINTAGE,
        true,
        Array.from({ length: 4 }, () => jpeg(1200, 1600)),
      ),
    ).rejects.toMatchObject({ code: "VALIDATION" });
    expect(state.stored.size).toBe(0);
  });

  it("one unusable photo stops the whole contribution before anything is stored", async () => {
    const { service, state } = fake();
    await expect(
      service.submit(VINTAGE, true, [jpeg(1200, 1600), jpeg(200, 300)]),
    ).rejects.toMatchObject({ code: "UPLOAD_REJECTED" });
    expect(state.stored.size).toBe(0);
    expect(state.submits).toBe(0);
  });

  it("when storing fails part-way, the photos already stored go again", async () => {
    const { service, state } = fake({ storeLimit: 2 });
    await expect(
      service.submit(VINTAGE, true, [
        jpeg(1200, 1600, 1),
        jpeg(1200, 1600, 2),
        jpeg(1200, 1600, 3),
      ]),
    ).rejects.toMatchObject({ code: "INTERNAL" });
    expect(state.removed).toEqual(["me/0.jpg", "me/1.jpg"]);
    expect(state.submits).toBe(0);
  });

  it("when the contribution cannot be recorded, every stored photo goes again", async () => {
    const { service, state } = fake({ failSubmit: true });
    await expect(
      service.submit(VINTAGE, true, [jpeg(1200, 1600, 1), jpeg(1200, 1600, 2)]),
    ).rejects.toThrow();
    expect(state.removed).toEqual(["me/0.jpg", "me/1.jpg"]);
  });
});

describe("the library's pictures", () => {
  it("a library that cannot be read is simply empty, so the app keeps its own bottle", async () => {
    const service = createBottleLibraryService({
      repo: {
        submit: async () => ({ id: "x", points: 0 }),
        points: async () => 0,
        art: async () => {
          throw new Error("function missing");
        },
        artFile: async () => null,
        status: async () => [],
        active: async () => new Map(),
        withdraw: async () => "missing" as const,
        invite: async () => null,
        dismissInvite: async () => {},
      },
      store: async () => null,
      remove: async () => {},
    });
    expect((await service.art(["w1"])).size).toBe(0);
    await expect(service.artFile("a1")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("one active contribution per wine (Sprint T)", () => {
  it("a second contribution while one is active is refused, its uploaded files removed, no points paid", async () => {
    const { service, state } = fake({ oneActive: true });
    expect((await service.submit(VINTAGE, true, [jpeg(1200, 1600)])).points).toBe(10);
    await expect(
      service.submit(VINTAGE, true, [jpeg(1200, 1600, 1), jpeg(1200, 1600, 2)]),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    // the refused contribution's two files are gone again; the first one's file stays
    expect(state.removed).toEqual(["me/1.jpg", "me/2.jpg"]);
    expect(state.points).toBe(10);
    expect(state.submits).toBe(1);
  });

  it("two requests at once: the one the database refuses leaves no files behind", async () => {
    const { service, state } = fake({ oneActive: true });
    const results = await Promise.allSettled([
      service.submit(VINTAGE, true, [jpeg(1200, 1600)]),
      service.submit(VINTAGE, true, [jpeg(1200, 1600)]),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(state.removed).toHaveLength(1);
    expect(state.stored.size - state.removed.length).toBe(1);
    expect(state.points).toBe(10);
  });

  it("a status or invitation that cannot be read is unknown, never an error for the page", async () => {
    const { service } = fake({ failStatus: true });
    await expect(service.status(["w1"])).resolves.toBeNull();
    await expect(service.invite("h1")).resolves.toBeNull();
  });
});

describe("roles and content of a contribution (20261211000061)", () => {
  it("passes each photo's role and the hash of its CLEANED bytes to the database, in the order sent", async () => {
    const { service, state } = fake();
    await service.submit(
      VINTAGE,
      true,
      [jpeg(1200, 1600, 1), jpeg(1200, 1600, 2)],
      ["front", "extra"],
    );
    const [front, extra] = state.photos[0]!;
    expect([front!.role, extra!.role]).toEqual(["front", "extra"]);
    expect(front!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(front!.sha256).not.toBe(extra!.sha256);
    // the hash is of what is stored (EXIF gone), not of what was uploaded
    expect(front!.sha256).toBe(contentHash(state.stored.get(front!.path)!));
    expect(front!.sha256).not.toBe(contentHash(jpeg(1200, 1600, 1)));
  });

  it("an app that sends no roles is served as before: no role is passed, the hash still is", async () => {
    const { service, state } = fake();
    await service.submit(VINTAGE, true, [jpeg(1200, 1600, 1), jpeg(1200, 1600, 2)]);
    expect(state.photos[0]!.map((p) => "role" in p)).toEqual([false, false]);
    expect(state.photos[0]!.every((p) => /^[0-9a-f]{64}$/.test(p.sha256 ?? ""))).toBe(true);
  });

  it.each([
    [["back"], 1],
    [["front", "front"], 2],
    [["front"], 2],
    [["back", "extra"], 2],
  ] as const)(
    "refuses roles that do not add up (%j) before anything is stored",
    async (roles, n) => {
      const { service, state } = fake();
      await expect(
        service.submit(
          VINTAGE,
          true,
          Array.from({ length: n }, (_, i) => jpeg(1200, 1600, i + 1)),
          [...roles],
        ),
      ).rejects.toMatchObject({ code: "VALIDATION" });
      expect(state.stored.size).toBe(0);
      expect(state.submits).toBe(0);
    },
  );

  it("the same photo twice in one contribution is refused before anything is stored", async () => {
    const { service, state } = fake();
    await expect(
      service.submit(VINTAGE, true, [jpeg(1200, 1600), jpeg(1200, 1600)], ["front", "back"]),
    ).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
      message: BOTTLE_PHOTO_REFUSALS.duplicate,
    });
    expect(state.stored.size).toBe(0);
  });

  it("...also when the two uploads differ only in what is stripped (their EXIF)", async () => {
    const { service, state } = fake();
    const plain = jpeg(1200, 1600);
    const other = plain.slice();
    other[other.indexOf(0x45) + 8] = 9; // one byte inside the EXIF segment
    expect(contentHash(plain)).not.toBe(contentHash(other));
    await expect(service.submit(VINTAGE, true, [plain, other])).rejects.toMatchObject({
      code: "UPLOAD_REJECTED",
    });
    expect(state.stored.size).toBe(0);
  });
});

describe("where I stand, with my own contribution", () => {
  const WINE = "5d0c7a1e-2b3c-4d5e-8f6a-7b8c9d0e1f2a";
  it("a submitted wine says which contribution is mine and whether it can be withdrawn", async () => {
    const { service } = fake({
      status: "submitted",
      active: { [WINE]: { id: "sub-1", points: 10, withdrawable: true } },
    });
    expect(await service.status([WINE])).toEqual([
      {
        wineId: WINE,
        status: "submitted",
        points: 0,
        mine: { id: "sub-1", points: 10, withdrawable: true, sentAt: "2026-12-01T10:00:00Z" },
      },
    ]);
  });

  it("before the database step, or when it cannot be read, the status is as it always was", async () => {
    for (const active of [null, "fail"] as const) {
      const { service } = fake({ status: "submitted", active });
      expect(await service.status([WINE])).toEqual([
        { wineId: WINE, status: "submitted", points: 0 },
      ]);
    }
  });

  it("a wine that is not submitted never carries a contribution", async () => {
    const { service } = fake({
      status: "published",
      active: { [WINE]: { id: "sub-1", points: 10, withdrawable: false } },
    });
    expect(await service.status([WINE])).toEqual([
      { wineId: WINE, status: "published", points: 0 },
    ]);
  });
});

describe("withdrawing a contribution", () => {
  it("the database goes first, then the files it named; the points taken back are reported", async () => {
    const { service, state } = fake({ withdraw: { points: 10, paths: ["me/0.jpg", "me/1.jpg"] } });
    state.points = 10;
    expect(await service.withdraw("sub-1")).toEqual({ id: "sub-1", points: 10, total: 0 });
    expect(state.withdrawn).toEqual(["sub-1"]);
    expect(state.removed).toEqual(["me/0.jpg", "me/1.jpg"]);
  });

  it("only my own contribution is written to the privacy ledger: an id that is not mine gets no record", async () => {
    const written: ActionSpec[][] = [];
    const guard: Guard = async (specs, run) => {
      written.push([...(typeof specs === "function" ? await specs() : specs)]);
      return run();
    };
    const mine = async (id: string): Promise<ActionSpec[]> =>
      id === "sub-1" ? [{ kind: "submission", fields: [id], auth: "user" }] : [];
    const own = fake({ withdraw: { points: 0, paths: [] }, guard, mine });
    await own.service.withdraw("sub-1");
    expect(written).toEqual([[{ kind: "submission", fields: ["sub-1"], auth: "user" }]]);
    written.length = 0;
    const other = fake({ withdraw: "refused", guard, mine });
    await expect(other.service.withdraw("someone-elses")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(written).toEqual([[]]);
  });

  it("a refusal by the database removes no file", async () => {
    const { service, state } = fake({ withdraw: "refused" });
    await expect(service.withdraw("someone-elses")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(state.removed).toEqual([]);
  });

  it("before the database step it says so kindly, and changes nothing", async () => {
    const { service, state } = fake({ withdraw: "missing" });
    await expect(service.withdraw("sub-1")).rejects.toMatchObject({
      code: "CONFLICT",
      message: BOTTLE_PHOTO_REFUSALS.withdrawUnavailable,
    });
    expect(state.removed).toEqual([]);
  });

  it("files that cannot be removed just now do not undo the withdrawal: it is logged, without the paths", async () => {
    logError.mockClear();
    const { service } = fake({
      withdraw: { points: 0, paths: ["me/0.jpg"] },
      failRemove: true,
    });
    await expect(service.withdraw("sub-1")).resolves.toMatchObject({ id: "sub-1", points: 0 });
    expect(logError).toHaveBeenCalledWith("bottle_photo_withdraw_files_left", expect.any(Error), {
      files: 1,
    });
    expect(JSON.stringify(logError.mock.calls)).not.toContain("me/0.jpg");
  });
});
