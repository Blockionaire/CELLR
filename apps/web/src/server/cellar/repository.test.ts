import { describe, expect, it } from "vitest";
import { isMissingTable, toImageRef, toVintage, VINTAGE_COLUMNS } from "./repository";

describe("a database that has not had the tastings step yet", () => {
  it("is recognised from what PostgREST and Postgres say", () => {
    expect(isMissingTable({ code: "PGRST205" })).toBe(true); // "Could not find the table … in the schema cache"
    expect(isMissingTable({ code: "42P01" })).toBe(true); // "relation … does not exist"
    expect(isMissingTable({ code: "PGRST200" })).toBe(true); // no relationship to it, when joined from another query
  });
  it("is not confused with other trouble", () => {
    for (const code of ["42501", "23505", "PGRST116", "PGRST301", "", undefined])
      expect(isMissingTable({ code })).toBe(false);
  });
});

describe("a back label before the attach-if-empty step has been run", () => {
  it("is never put on unconditionally: the missing function is an error, and no bottle is written", async () => {
    const { createCellarRepository } = await import("./repository");
    for (const code of ["PGRST202", "42883"]) {
      const writes: string[] = [];
      const db = {
        rpc: async () => ({ data: null, error: { code, message: "function not found" } }),
        from: (table: string) => {
          writes.push(table);
          throw new Error(`must not touch ${table}`);
        },
      };
      const repo = createCellarRepository(
        db as unknown as Parameters<typeof createCellarRepository>[0],
      );
      await expect(repo.attachBackIfEmpty("h1", "v1", "img1")).rejects.toBeTruthy();
      expect(writes).toEqual([]);
    }
  });
});

describe("a year asked of the shared catalogue", () => {
  const ask = async (code: string) => {
    const { createCellarRepository } = await import("./repository");
    const repo = createCellarRepository(
      {} as Parameters<typeof createCellarRepository>[0],
      {
        catalogVintage: async () => ({ data: null, error: { code, message: "no such function" } }),
      } as never,
    );
    return repo.catalogVintage("w1", 1999);
  };
  it("before the step has been run there is none", async () => {
    expect(await ask("PGRST202")).toBeNull();
  });
  it("a step that is there but misses something inside is an error, never 'not run yet'", async () => {
    await expect(ask("42883")).rejects.toMatchObject({ code: "INTERNAL" });
  });
});

describe("a swap before the swap step has been run", () => {
  it("is never done as two moves: the missing function is an error, and no bottle is written", async () => {
    const { createCellarRepository } = await import("./repository");
    const spot = { locationId: "u1", row: 1, col: 1 };
    for (const code of ["PGRST202", "42883"]) {
      const writes: string[] = [];
      const db = {
        rpc: async () => ({ data: null, error: { code, message: "function not found" } }),
        from: (table: string) => {
          writes.push(table);
          throw new Error(`must not touch ${table}`);
        },
      };
      const repo = createCellarRepository(
        db as unknown as Parameters<typeof createCellarRepository>[0],
      );
      await expect(
        repo.swapBottles("h1", { bottleId: "a", ...spot }, { bottleId: "b", ...spot, col: 2 }),
      ).rejects.toBeTruthy();
      expect(writes).toEqual([]);
    }
  });
});

describe("a wine's grapes", () => {
  /** `public.wine_grapes` of one wine and `public.grapes` (normalized_name → id), with every write in order. */
  async function grapesOf(has: number[], table: Record<string, number> = {}) {
    const { createCellarRepository } = await import("./repository");
    const writes: string[] = [];
    const from = (name: string) => {
      if (name === "grapes")
        return {
          select: () => ({
            in: async (column: string, names: string[]) => ({
              data: names
                .filter((n) => column === "normalized_name" && n in table)
                .map((n) => ({ id: table[n], normalized_name: n })),
              error: null,
            }),
          }),
        };
      return {
        select: () => ({
          eq: () => ({
            limit: async () => ({ data: has.map((grape_id) => ({ grape_id })), error: null }),
          }),
        }),
        upsert: async (rows: Array<{ wine_id: string; grape_id: number }>, options: unknown) => {
          // a grape that is there already keeps its share
          expect(options).toEqual({ onConflict: "wine_id,grape_id", ignoreDuplicates: true });
          writes.push(...rows.map((r) => `+${r.wine_id} ${r.grape_id}`));
          return { error: null };
        },
        delete: () => ({
          eq: (_column: string, wine: string) => ({
            in: async (_c: string, ids: number[]) => {
              writes.push(...ids.map((id) => `-${wine} ${id}`));
              return { error: null };
            },
          }),
        }),
      };
    };
    const repo = createCellarRepository({ from } as unknown as Parameters<
      typeof createCellarRepository
    >[0]);
    return { repo, writes };
  }

  it("are found whatever accents, capitals or other name they are written with", async () => {
    const { repo } = await grapesOf([], { mourvedre: 1, syrah: 2, merlot: 3 });
    // the row may be written "Mourvedre" or "MOURVÈDRE": its normalized name is what counts
    expect(await repo.findGrapes(["Mourvèdre", "SHIRAZ", "Merlot", "merlot"])).toEqual({
      ids: [1, 2, 3],
      missing: [],
    });
  });

  it("that are not in the database are named, known to us or not", async () => {
    const { repo } = await grapesOf([], { merlot: 3 });
    expect(await repo.findGrapes(["Saperavi", "Merlot", "Onbekend"])).toEqual({
      ids: [3],
      missing: ["Saperavi", "Onbekend"],
    });
    expect(await repo.findGrapes([])).toEqual({ ids: [], missing: [] });
  });

  it("are first the row of exactly that name, then the one it is another name for", async () => {
    const both = await grapesOf([], { shiraz: 7, syrah: 2 });
    expect((await both.repo.findGrapes(["Shiraz"])).ids).toEqual([7]);
    // a grape only the database knows
    const newer = await grapesOf([], { "nieuwe druif": 9 });
    expect((await newer.repo.findGrapes(["Nieuwe Druif"])).ids).toEqual([9]);
  });

  it("are filled in only where the wine has none", async () => {
    const empty = await grapesOf([]);
    await empty.repo.fillWineGrapes("w1", [3]);
    expect(empty.writes).toEqual(["+w1 3"]);
    const full = await grapesOf([2]);
    await full.repo.fillWineGrapes("w1", [3]);
    expect(full.writes).toEqual([]);
  });

  it("are changed by an edit: what is new first, then only what is named as gone", async () => {
    const { repo, writes } = await grapesOf([2, 3]);
    await repo.changeWineGrapes("w1", [3, 4], [2]);
    expect(writes).toEqual(["+w1 3", "+w1 4", "-w1 2"]);
    writes.length = 0;
    await repo.changeWineGrapes("w1", [3], []);
    expect(writes).toEqual(["+w1 3"]);
    writes.length = 0;
    // the same grape under two names, one in and one out: it stays
    await repo.changeWineGrapes("w1", [3], [3]);
    expect(writes).toEqual(["+w1 3"]);
  });

  it("are read by their share, and by name where there is none", () => {
    const row = (wine_grapes: Array<{ pct: number | null; grapes: { name: string } | null }>) =>
      toVintage({
        id: "v1",
        year: 2019,
        wines: {
          id: "w1",
          name: "Alpha",
          appellation: null,
          producers: { name: "Test" },
          wine_grapes,
        },
      } as unknown as Parameters<typeof toVintage>[0]).wine.grapes;
    expect(
      row([
        { pct: null, grapes: { name: "Syrah" } },
        { pct: null, grapes: { name: "Grenache" } },
        { pct: 60, grapes: { name: "Viognier" } },
        { pct: null, grapes: null },
      ]),
    ).toEqual(["Viognier", "Grenache", "Syrah"]);
    expect(row([])).toEqual([]);
  });

  it("a page's wine is known as the catalogue's or not, which the page itself does not say", () => {
    // without the column every wine would pass for the household's own
    expect(VINTAGE_COLUMNS).toMatch(/wines!inner\([^)]*\bstatus\b/);
    const read = (status: string) =>
      toVintage({
        id: "v1",
        year: 2019,
        wines: { id: "w1", name: "Alpha", status, producers: { name: "Test" } },
      } as unknown as Parameters<typeof toVintage>[0]);
    expect(read("canonical").shared).toBe(true);
    expect(read("provisional").shared).toBe(false);
    expect(read("canonical").wine).toEqual(read("provisional").wine);
  });
});

describe("a write to one bottle", () => {
  it("asks for a bottle without a place only when told to, in the write itself", async () => {
    const { createCellarRepository } = await import("./repository");
    const filters: string[] = [];
    const chain = {
      update: () => chain,
      eq: (c: string, v: unknown) => (filters.push(`${c}=${String(v)}`), chain),
      in: (c: string, v: string[]) => (filters.push(`${c} in ${v.join()}`), chain),
      is: (c: string, v: unknown) => (filters.push(`${c} is ${String(v)}`), chain),
      select: () => chain,
      maybeSingle: async () => ({ data: null, error: null }),
    };
    const repo = createCellarRepository({ from: () => chain } as unknown as Parameters<
      typeof createCellarRepository
    >[0]);
    const to = { locationId: "u1", row: 1, col: 1 };
    const always = ["id=a", "household_id=h1", "status in in_cellar"];
    await repo.updateBottle("h1", "a", to, ["in_cellar"]);
    expect(filters.splice(0)).toEqual(always);
    await repo.updateBottle("h1", "a", to, ["in_cellar"], { unplaced: false });
    expect(filters.splice(0)).toEqual(always);
    await repo.updateBottle("h1", "a", to, ["in_cellar"], { unplaced: true });
    expect(filters.splice(0)).toEqual([...always, "location_id is null"]);
  });
});

describe("the old API's edit of a place, next to Smart Cellar templates (sprint 1C)", () => {
  type Answer = { data: unknown; error: { code: string; message?: string } | null };
  /** A PostgREST client that answers from a script and writes down every statement it was asked for. */
  function fakeDb(script: { shape?: Answer; update?: Answer; exists?: Answer }) {
    const statements: Array<{ op: string; columns?: string; values?: unknown; filters: string[] }> =
      [];
    const statement = (op: string, extra: { columns?: string; values?: unknown }) => {
      const s = { op, ...extra, filters: [] as string[] };
      statements.push(s);
      const chain = {
        eq: (c: string, v: unknown) => (s.filters.push(`${c}=${String(v)}`), chain),
        is: (c: string, v: unknown) => (s.filters.push(`${c} is ${String(v)}`), chain),
        select: (columns: string) => ((s.columns = columns), chain),
        not: () => chain,
        order: () => chain,
        // the bottles per place that follow a successful update: none here
        range: async () => ({ data: [], error: null }),
        maybeSingle: async (): Promise<Answer> => {
          if (s.op === "update") return script.update ?? { data: null, error: null };
          if (s.columns?.startsWith("template")) return script.shape ?? { data: null, error: null };
          return script.exists ?? { data: null, error: null };
        },
      };
      return chain;
    };
    const db = {
      from: () => ({
        select: (columns: string) => statement("select", { columns }),
        update: (values: unknown) => statement("update", { values }),
      }),
      // the count of bottles after a successful update
      rpc: async () => ({ data: null, error: null }),
    };
    return { db, statements };
  }
  const updated = {
    data: { id: "p", label: "Rack", kind: "rack", grid_rows: 6, grid_cols: 8 },
    error: null,
  };
  const repoOn = async (db: unknown) => {
    const { createCellarRepository } = await import("./repository");
    return createCellarRepository(db as Parameters<typeof createCellarRepository>[0]);
  };
  const attempt = async (
    db: unknown,
    patch: Parameters<Awaited<ReturnType<typeof repoOn>>["updateStorage"]>[2],
  ) => {
    const repo = await repoOn(db);
    try {
      return { result: await repo.updateStorage("h", "p", patch) };
    } catch (error) {
      return { error: error as { code: string; message: string; retryable: boolean } };
    }
  };

  it("a rename asks nothing about templates", async () => {
    const { db, statements } = fakeDb({ update: { data: null, error: null } });
    expect((await attempt(db, { label: "New name" })).result).toBeNull();
    expect(statements.map((s) => s.op)).toEqual(["update"]);
    expect(statements[0]!.filters).not.toContain("template is null");
  });

  it("a database without the Smart Cellar step: edited exactly as before (no template filter)", async () => {
    const { db, statements } = fakeDb({
      shape: { data: null, error: { code: "42703", message: "column template does not exist" } },
      update: { data: null, error: null },
    });
    await attempt(db, { rows: 6 });
    const write = statements.find((s) => s.op === "update")!;
    expect(write.filters).toEqual(["household_id=h", "id=p"]);
  });

  it("a permission error is not taken for a missing column: the edit stops there", async () => {
    const { db, statements } = fakeDb({
      shape: { data: null, error: { code: "42501", message: "permission denied" } },
    });
    expect((await attempt(db, { rows: 6 })).error?.code).toBe("FORBIDDEN");
    expect(statements.some((s) => s.op === "update")).toBe(false);
  });

  it("a place without a template: edited as before, only while it still has none", async () => {
    const { db, statements } = fakeDb({
      shape: {
        data: { template: null, kind: "rack", grid_rows: 5, grid_cols: 8, cell_capacity: 1 },
        error: null,
      },
      update: { data: null, error: null },
      exists: { data: null, error: null },
    });
    await attempt(db, { kind: "fridge", rows: 30 });
    const write = statements.find((s) => s.op === "update")!;
    expect(write.values).toEqual({ kind: "fridge", grid_rows: 30 });
    expect(write.filters).toContain("template is null");
  });

  it("a place with a template: its kind is not changed, its size stays inside the template", async () => {
    const cooler = {
      data: {
        template: "cooler_dual",
        kind: "fridge",
        grid_rows: 8,
        grid_cols: 4,
        cell_capacity: 1,
      },
      error: null,
    };
    for (const [patch, code] of [
      [{ kind: "rack" }, "CONFLICT"],
      [{ rows: 30 }, "VALIDATION"],
    ] as const) {
      const { db, statements } = fakeDb({ shape: cooler });
      expect((await attempt(db, patch)).error?.code, JSON.stringify(patch)).toBe(code);
      expect(statements.some((s) => s.op === "update")).toBe(false);
    }
    // a size it allows goes through, tied to the template it was checked against
    const { db, statements } = fakeDb({ shape: cooler, update: { data: null, error: null } });
    await attempt(db, { rows: 10 });
    expect(statements.find((s) => s.op === "update")!.filters).toContain("template=cooler_dual");
  });

  it("a template this server does not know: only a rename", async () => {
    const { db, statements } = fakeDb({
      shape: {
        data: {
          template: "hex_rack_2031",
          kind: "rack",
          grid_rows: 3,
          grid_cols: 4,
          cell_capacity: 1,
        },
        error: null,
      },
    });
    expect((await attempt(db, { cols: 5 })).error?.code).toBe("CONFLICT");
    expect(statements.some((s) => s.op === "update")).toBe(false);
  });

  it("the template changed after the check: refused as a conflict to retry, nothing written", async () => {
    const { db } = fakeDb({
      shape: {
        data: { template: null, kind: "rack", grid_rows: 5, grid_cols: 8, cell_capacity: 1 },
        error: null,
      },
      update: { data: null, error: null }, // the filter `template is null` matched nothing
      exists: { data: { id: "p" }, error: null }, // but the place is there
    });
    const { error } = await attempt(db, { rows: 6 });
    expect(error?.code).toBe("CONFLICT");
    expect(error?.retryable).toBe(true);
    // and a place that is simply gone is "not found", as before
    const gone = fakeDb({
      shape: { data: null, error: null },
    });
    expect((await attempt(gone.db, { rows: 6 })).result).toBeNull();
  });

  it("the successful edit of a place without a template answers as it always did", async () => {
    const { db } = fakeDb({
      shape: {
        data: { template: null, kind: "rack", grid_rows: 5, grid_cols: 8, cell_capacity: 1 },
        error: null,
      },
      update: updated,
    });
    expect((await attempt(db, { rows: 6 })).result).toEqual({
      id: "p",
      label: "Rack",
      kind: "rack",
      rows: 6,
      cols: 8,
      used: 0,
    });
  });
});

describe("the inventory", () => {
  it("reads each bottle's size, so a half bottle and a magnum are not counted as 75 cl", async () => {
    const { createCellarRepository } = await import("./repository");
    const selects: string[] = [];
    const bottle = (id: string, format_ml: number) => ({
      id,
      created_at: "2026-10-01T10:00:00Z",
      front_image_id: null,
      format_ml,
      location_id: null,
      loc_row: null,
      loc_col: null,
      purchase_price_cents: null,
      currency: null,
      wine_vintages: {
        id: "v1",
        year: 2019,
        wines: {
          id: "w1",
          name: "Grand Vin",
          wine_type: "red",
          region: null,
          appellation: null,
          country_code: null,
          producers: { name: "Château Test" },
        },
      },
      cellar_locations: null,
    });
    const query = {
      select: (columns: string) => {
        selects.push(columns);
        return query;
      },
      eq: () => query,
      order: () => query,
      range: async () => ({ data: [bottle("a", 375), bottle("b", 1500)], error: null }),
    };
    const db = { from: () => query };
    const repo = createCellarRepository(
      db as unknown as Parameters<typeof createCellarRepository>[0],
    );
    const rows = await repo.listInventory("h1");
    expect(selects[0]).toContain("format_ml");
    expect(rows.map((r) => [r.bottleId, r.formatMl])).toEqual([
      ["a", 375],
      ["b", 1500],
    ]);
  });
});

describe("adding bottles once per key: what the database answered", () => {
  type Rpc = (name: string, args: Record<string, unknown>) => Promise<unknown>;
  const addOnce = async (rpc: Rpc) => {
    const { createBottleAddOnce } = await import("./repository");
    return createBottleAddOnce({ rpc } as unknown as Parameters<typeof createBottleAddOnce>[0]);
  };
  const row = {
    vintageId: "v1",
    formatMl: 750,
    locationId: "u1",
    row: 2,
    col: 3,
    priceCents: 1250,
    currency: "EUR",
    purchasedAt: "2026-12-01",
  };
  const stored = { bottleIds: ["b1"], placed: 1, unplaced: 0, firstRow: 2, firstCol: 3 };

  it("before the database step is taken both calls answer null", async () => {
    for (const code of ["PGRST202", "42883"]) {
      const once = await addOnce(async () => ({ data: null, error: { code } }));
      expect(await once.lookup("h1", "k1")).toBeNull();
      expect(
        await once.insert("h1", "k1", "hash", [row], { placed: 1, unplaced: 0, firstSlot: null }),
      ).toBeNull();
    }
  });

  it("sends the rows as the bottles table names them, and numbers only next to them", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const once = await addOnce(async (_name, args) => {
      sent.push(args);
      return { data: { status: "added", result: stored }, error: null };
    });
    const outcome = await once.insert("h1", "k1", "hash", [row], {
      placed: 1,
      unplaced: 0,
      firstSlot: { row: 2, col: 3 },
    });
    expect(outcome).toEqual({
      status: "added",
      answer: { bottleIds: ["b1"], placed: 1, unplaced: 0, firstSlot: { row: 2, col: 3 } },
    });
    expect(sent[0]).toEqual({
      p_household: "h1",
      p_key: "k1",
      p_request_hash: "hash",
      p_rows: [
        {
          vintage_id: "v1",
          format_ml: 750,
          location_id: "u1",
          loc_row: 2,
          loc_col: 3,
          purchase_price_cents: 1250,
          currency: "EUR",
          purchased_at: "2026-12-01",
          purchased_from: null,
          notes: null,
          front_image_id: null,
        },
      ],
      p_summary: { placed: 1, unplaced: 0, firstRow: 2, firstCol: 3 },
    });
  });

  it("reads a replay, a mismatch and a stored answer", async () => {
    const replay = await addOnce(async () => ({
      data: { status: "replayed", result: stored },
      error: null,
    }));
    expect(
      await replay.insert("h1", "k1", "hash", [row], { placed: 9, unplaced: 9, firstSlot: null }),
    ).toMatchObject({ status: "replayed", answer: { bottleIds: ["b1"], placed: 1 } });
    // a key used for another request: nothing added, and what the first request added comes with it
    const mismatch = await addOnce(async () => ({
      data: { status: "mismatch", result: stored },
      error: null,
    }));
    expect(
      await mismatch.insert("h1", "k1", "hash", [row], { placed: 9, unplaced: 9, firstSlot: null }),
    ).toMatchObject({ status: "mismatch", answer: { bottleIds: ["b1"], placed: 1 } });
    const known = await addOnce(async () => ({
      data: { hash: "abc", result: stored },
      error: null,
    }));
    expect(await known.lookup("h1", "k1")).toEqual({
      hash: "abc",
      answer: { bottleIds: ["b1"], placed: 1, unplaced: 0, firstSlot: { row: 2, col: 3 } },
    });
    const unknown = await addOnce(async () => ({ data: null, error: null }));
    expect(await unknown.lookup("h1", "k1")).toBeNull();
  });

  it("a spot that was just taken is the same conflict as the plain insert gives", async () => {
    const once = await addOnce(async () => ({
      data: null,
      error: {
        code: "23505",
        message: 'duplicate key value violates unique constraint "bottles_slot_unique"',
      },
    }));
    await expect(
      once.insert("h1", "k1", "hash", [row], { placed: 1, unplaced: 0, firstSlot: null }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("an answer it cannot read is an error, never bottles that may not exist", async () => {
    const once = await addOnce(async () => ({
      data: { status: "added", result: { bottleIds: "b1" } },
      error: null,
    }));
    await expect(
      once.insert("h1", "k1", "hash", [row], { placed: 1, unplaced: 0, firstSlot: null }),
    ).rejects.toMatchObject({ code: "INTERNAL" });
  });
});

describe("the active household: the profile and its household in one round trip", () => {
  type Answer = { data: unknown; error: null | { code: string; message: string } };
  function fakeDb(answers: Record<string, Answer>) {
    const asked: { table: string; select: string }[] = [];
    const db = {
      from: (table: string) => {
        const query = {
          select: (select: string) => {
            asked.push({ table, select });
            return query;
          },
          eq: () => query,
          order: () => query,
          limit: () => query,
          maybeSingle: async () => answers[table] ?? { data: null, error: null },
        };
        return query;
      },
    };
    return { db, asked };
  }
  async function repoFor(db: unknown) {
    const { createCellarRepository } = await import("./repository");
    return createCellarRepository(db as Parameters<typeof createCellarRepository>[0]);
  }

  it("takes the household embedded in the profile, without a second query", async () => {
    const { db, asked } = fakeDb({
      profiles: {
        data: { active_household_id: "h1", active: { id: "h1", currency: "EUR" } },
        error: null,
      },
      households: { data: { id: "other", currency: "USD" }, error: null },
    });
    expect(await (await repoFor(db)).getActiveHousehold("u1")).toEqual({
      id: "h1",
      currency: "EUR",
    });
    expect(asked).toEqual([
      {
        table: "profiles",
        select:
          "active_household_id, active:households!profiles_active_household_id_fkey(id, currency)",
      },
    ]);
  });

  it("a pointer RLS hides (no longer a member) embeds nothing: the first household it can see", async () => {
    const { db, asked } = fakeDb({
      profiles: { data: { active_household_id: "gone", active: null }, error: null },
      households: { data: { id: "h2", currency: "GBP" }, error: null },
    });
    expect(await (await repoFor(db)).getActiveHousehold("u1")).toEqual({
      id: "h2",
      currency: "GBP",
    });
    expect(asked.map((a) => a.table)).toEqual(["profiles", "households"]);
  });

  it("no profile row: the first household it can see, or none", async () => {
    const first = fakeDb({
      profiles: { data: null, error: null },
      households: { data: { id: "h3", currency: "EUR" }, error: null },
    });
    expect(await (await repoFor(first.db)).getActiveHousehold("u1")).toEqual({
      id: "h3",
      currency: "EUR",
    });
    const none = fakeDb({
      profiles: { data: null, error: null },
      households: { data: null, error: null },
    });
    expect(await (await repoFor(none.db)).getActiveHousehold("u1")).toBeNull();
  });

  it("a database error is an error, never a guessed household", async () => {
    const { db } = fakeDb({
      profiles: { data: null, error: { code: "PGRST200", message: "no relationship" } },
    });
    await expect((await repoFor(db)).getActiveHousehold("u1")).rejects.toBeTruthy();
  });
});

describe("a merge undone because the household's members changed at that moment (0089)", () => {
  it("says so, and that trying again is fine", async () => {
    const { mergeWinesError } = await import("./repository");
    const raced = mergeWinesError({ code: "40001", message: "membership_changing" });
    expect(raced.code).toBe("CONFLICT");
    expect(raced.retryable).toBe(true);
    expect(raced.message).toBe(
      "The members of this household changed at the same moment, so nothing was merged. Try again.",
    );
  });
});

describe("a merge undone by the database because someone else was changing one of the wines (a deadlock)", () => {
  it("says so, and that trying again is fine", async () => {
    const { mergeWinesError } = await import("./repository");
    const undone = mergeWinesError({ code: "40P01", message: "deadlock detected" });
    expect(undone.code).toBe("CONFLICT");
    expect(undone.retryable).toBe(true);
    expect(undone.message).toBe(
      "Someone else was changing this wine at the same moment, so nothing was merged. Try again.",
    );
  });
});

describe("a merge the database refuses since 0096", () => {
  it("says which of the four reasons it is, each in its own words, and that both languages have them", async () => {
    const { mergeWinesError } = await import("./repository");
    const { knownMessage } = await import("@cellr/domain");
    const said = [
      "merge_photos_twice",
      "merge_photo_other_wine",
      "merge_review_of_other",
      "merge_lookup_running",
    ].map((message) => mergeWinesError({ code: "P0001", message }));
    expect(said.map((e) => e.code)).toEqual(Array(4).fill("CONFLICT"));
    expect(said.map((e) => knownMessage(e.message))).toEqual([
      "mergePhotosTwice",
      "mergePhotoOtherWine",
      "mergeReviewOfOther",
      "mergeLookupRunning",
    ]);
  });
  it("asks to try again when the wine that stays was linked to another one meanwhile", async () => {
    const { mergeWinesError } = await import("./repository");
    const undone = mergeWinesError({ code: "40001", message: "merge_photos_changed" });
    expect([undone.code, undone.retryable]).toEqual(["CONFLICT", true]);
    expect(undone.message).toContain("Try again.");
  });
});

describe("what a merge would take away", () => {
  const SOURCE = "00000000-0000-4000-8000-000000000001";
  const TARGET = "00000000-0000-4000-8000-000000000002";
  const row = (id: string, status: string, abv: number | null, grapes: number[]) => ({
    id,
    status,
    owner_household_id: status === "canonical" ? null : "the wine's own household",
    wine_vintages: [{ year: 2015, abv }],
    wine_grapes: grapes.map((grape_id) => ({ grape_id, pct: null })),
  });
  const lossesOf = async (rows: unknown[], reviews = 0) => {
    const { createCellarRepository } = await import("./repository");
    const asked: unknown[] = [];
    const db = {
      from: () => ({
        select: () => ({ in: async () => ({ data: rows, error: null }) }),
      }),
    };
    const calls = {
      publishedReviewsOn: async (...a: unknown[]) => (asked.push(a), reviews),
    };
    const repo = createCellarRepository(
      db as unknown as Parameters<typeof createCellarRepository>[0],
      calls as unknown as Parameters<typeof createCellarRepository>[1],
    );
    return { losses: await repo.mergeLosses(SOURCE, TARGET), asked };
  };

  it("tells the two wines apart, whatever order they are answered in, and counts the reviews of the one that goes", async () => {
    const { losses, asked } = await lossesOf(
      [row(TARGET, "canonical", null, []), row(SOURCE, "provisional", 13.5, [7])],
      2,
    );
    expect(losses).toEqual({ shared: true, grapes: true, alcohol: true, reviews: 2 });
    // of the household the wine is of, whichever one is active
    expect(asked).toEqual([["the wine's own household", SOURCE]]);
  });
  it("refuses a catalogue wine as the one that goes, as the merge does, and counts nothing", async () => {
    await expect(
      lossesOf([row(SOURCE, "canonical", null, []), row(TARGET, "provisional", null, [])]),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("answers null when one of the two is not there for this person", async () => {
    expect((await lossesOf([row(SOURCE, "provisional", 13.5, [7])])).losses).toBeNull();
  });
});

describe("a merge undone because a wish was added at that moment (0089)", () => {
  it("says so, and that trying again is fine, only for merge_wishes_changed", async () => {
    const { mergeWinesError } = await import("./repository");
    const raced = mergeWinesError({ code: "40001", message: "merge_wishes_changed" });
    expect(raced.code).toBe("CONFLICT");
    expect(raced.retryable).toBe(true);
    expect(raced.message).toBe(
      "Someone changed the wishlist at the same moment, so nothing was merged. Try again.",
    );
  });
  it("does not take another 40001, or that message under another code, for it", async () => {
    const { mergeWinesError } = await import("./repository");
    for (const error of [
      { code: "40001", message: "could not serialize access due to concurrent update" },
      { code: "P0001", message: "merge_wishes_changed" },
    ]) {
      expect(mergeWinesError(error).message).not.toBe(
        "Someone changed the wishlist at the same moment, so nothing was merged. Try again.",
      );
    }
  });
});

describe("a picture as the screens get it", () => {
  const row = { id: "img-1", blur_color: null, width: 800, height: 1000, created_by: "u-1" };

  it("says which straightening of its label it has, so a label straightened again is another texture", () => {
    const one = toImageRef({ ...row, texture_path: "h/img-1/texture-aaaa.jpg" });
    const two = toImageRef({ ...row, texture_path: "h/img-1/texture-bbbb.jpg" });
    expect(one).toMatchObject({ id: "img-1", texture: true });
    expect(one.textureRev).toMatch(/^[0-9a-f]{8}$/);
    expect(two.textureRev).not.toBe(one.textureRev);
    // where the file is kept is not shown
    expect(JSON.stringify(one)).not.toContain("texture-aaaa");
  });

  it("has no revision without a straightened label", () => {
    const plain = toImageRef({ ...row, texture_path: null });
    expect(plain.texture).toBe(false);
    expect(plain).not.toHaveProperty("textureRev");
  });
});
