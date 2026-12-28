// Smoke test against the REAL Supabase stack (`supabase start`): the parts the plain-Postgres suite cannot see —
// Storage policies through the Storage API, the time PostgREST gives a call, and account deletion through the Auth
// admin API.
// Run by CI after `supabase start`; reads the local URL and keys from `supabase status -o env`.
import { execSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

const env = Object.fromEntries(
  execSync("supabase status -o env", { encoding: "utf8" })
    .split("\n")
    .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const URL = env.API_URL;
const ANON = env.ANON_KEY;
const SERVICE = env.SERVICE_ROLE_KEY;
if (!URL || !ANON || !SERVICE)
  throw new Error("supabase status did not give API_URL / ANON_KEY / SERVICE_ROLE_KEY");

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  (${detail})`}`);
  if (!ok) failed++;
};
const json = (r) => r.json().catch(() => ({}));

const admin = (path, init = {}) =>
  fetch(`${URL}${path}`, {
    ...init,
    headers: {
      apikey: SERVICE,
      authorization: `Bearer ${SERVICE}`,
      "content-type": "application/json",
      ...init.headers,
    },
  });

async function newUser(label) {
  const email = `${label}-${Date.now()}@example.test`;
  const password = `Pw-${randomUUID()}`; // throwaway user on a throwaway local stack
  const made = await json(
    await admin("/auth/v1/admin/users", {
      method: "POST",
      body: JSON.stringify({ email, password, email_confirm: true }),
    }),
  );
  const signIn = await json(
    await fetch(`${URL}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: ANON, "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
  );
  return { id: made.id, email, password, token: signIn.access_token };
}
const asUser = (u, path, init = {}) =>
  fetch(`${URL}${path}`, {
    ...init,
    headers: {
      apikey: u === writer ? SERVICE : ANON,
      authorization: `Bearer ${u.token}`,
      ...init.headers,
    },
  });

const writer = { token: SERVICE };
const rpc = async (u, fn, args) =>
  json(
    await asUser(u, `/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(args),
    }),
  );

// Bytes that start like a JPEG: the bucket checks the declared type and size, not the picture.
const jpeg = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9,
]);
const upload = (u, path, body, type) =>
  asUser(u, `/storage/v1/object/bottle-images/${path}`, {
    method: "POST",
    headers: { "content-type": type },
    body,
  });

const one = await newUser("smoke-one");
const two = await newUser("smoke-two");
check(
  "two users can sign in",
  Boolean(one.token && two.token),
  JSON.stringify({ one: !!one.token, two: !!two.token }),
);

const h1 = await rpc(one, "create_household", { p_name: "Smoke One" });
const h2 = await rpc(two, "create_household", { p_name: "Smoke Two" });
check(
  "each user can create a household",
  typeof h1 === "string" && typeof h2 === "string",
  JSON.stringify({ h1, h2 }),
);

const mine = `${h1}/img1/original.jpg`;
check(
  "a member cannot upload a processed photo directly",
  !(await upload(one, mine, jpeg, "image/jpeg")).ok,
);
check("the server uploads a processed photo", (await upload(writer, mine, jpeg, "image/jpeg")).ok);
check(
  "a PNG is refused (MIME allow-list)",
  !(await upload(writer, `${h1}/img1/x.png`, jpeg, "image/png")).ok,
);
check(
  "a file over 4 MB is refused",
  !(
    await upload(writer, `${h1}/img1/big.jpg`, new Uint8Array(4 * 1024 * 1024 + 1024), "image/jpeg")
  ).ok,
);
check(
  "nobody uploads into another household's folder",
  !(await upload(two, `${h1}/img1/stolen.jpg`, jpeg, "image/jpeg")).ok,
);
check(
  "a bare filename (no household folder) is refused",
  !(await upload(one, "loose.jpg", jpeg, "image/jpeg")).ok,
);

const read = (u) => asUser(u, `/storage/v1/object/authenticated/bottle-images/${mine}`);
check("a member can read their own file", (await read(one)).ok);
check("another household cannot read it", !(await read(two)).ok);
check(
  "anonymous cannot read it",
  !(
    await fetch(`${URL}/storage/v1/object/authenticated/bottle-images/${mine}`, {
      headers: { apikey: ANON },
    })
  ).ok,
);

// ---- Smart Cellar 3D, sprint 1B: the new columns, zones and functions through PostgREST itself -----------------
// The SQL suite proves the rules inside the database. This proves them at the door a client really uses: one HTTP
// request is one statement in one transaction, and a client names exactly the columns in its body.
const rest = async (u, method, path, body, prefer = "return=representation") => {
  const r = await asUser(u, `/rest/v1/${path}`, {
    method,
    headers: { "content-type": "application/json", prefer },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: await json(r) };
};
const refusedWith = (r, message) => r.status >= 400 && r.body?.message === message;
const sql = (statement) =>
  execSync(`psql "${env.DB_URL}" -X -qtA -v ON_ERROR_STOP=1 -c "${statement}"`, {
    encoding: "utf8",
  }).trim();

const producer = (
  await rest(one, "POST", "producers", {
    name: "Smoke Estate",
    country_code: "FR",
    owner_household_id: h1,
  })
).body[0];
const wine = (
  await rest(one, "POST", "wines", {
    producer_id: producer?.id,
    name: "Smoke",
    wine_type: "red",
    country_code: "FR",
    owner_household_id: h1,
  })
).body[0];
const vintage = (await rest(one, "POST", "wine_vintages", { wine_id: wine?.id, year: 2019 }))
  .body[0];
const cellar = (await rest(one, "POST", "cellars", { household_id: h1, name: "Smoke" })).body[0];
const place = async (label, extra = {}) =>
  (
    await rest(extra.template ? writer : one, "POST", "cellar_locations", {
      cellar_id: cellar?.id,
      household_id: h1,
      label,
      grid_rows: 5,
      grid_cols: 4,
      ...extra,
    })
  ).body[0];
const rack = await place("Rack");
const bottle = async (row, col, extra = {}) =>
  (
    await rest(one, "POST", "bottles", {
      household_id: h1,
      vintage_id: vintage?.id,
      location_id: rack?.id,
      loc_row: row,
      loc_col: col,
      ...extra,
    })
  ).body[0];
const b1 = await bottle(1, 1);
const b2 = await bottle(2, 2);
check(
  "REST: a place and a bottle made the way the app makes them get today's defaults",
  rack?.template === null &&
    rack?.cell_capacity === 1 &&
    rack?.slot_semantics === null &&
    b1?.loc_index === 1,
  JSON.stringify({ rack, b1 }),
);
const moved = await rest(one, "PATCH", `bottles?id=eq.${b1?.id}`, {
  location_id: rack?.id,
  loc_row: 3,
  loc_col: 3,
});
check(
  "REST: the app's move (place, row, col: no index) works and stays at index 1",
  moved.status === 200 && moved.body[0]?.loc_row === 3 && moved.body[0]?.loc_index === 1,
  JSON.stringify(moved),
);
check(
  "REST: more than one bottle per cell is refused while that is switched off, for a direct write too",
  refusedWith(
    await rest(writer, "PATCH", `cellar_locations?id=eq.${rack?.id}`, {
      template: "rack_double_depth",
      slot_semantics: "depth",
      cell_capacity: 2,
    }),
    "depth_not_enabled",
  ),
);
check(
  "REST: ...so an index above 1 has nowhere to go",
  refusedWith(
    await rest(writer, "PATCH", `bottles?id=eq.${b1?.id}`, { loc_index: 2 }),
    "slot_out_of_bounds",
  ),
);
check(
  "REST: the old swap still swaps two bottles of a rack",
  (await rpc(one, "swap_bottles", {
    p_household: h1,
    p_a: b1?.id,
    p_a_location: rack?.id,
    p_a_row: 3,
    p_a_col: 3,
    p_b: b2?.id,
    p_b_location: rack?.id,
    p_b_row: 2,
    p_b_col: 2,
  })) === "swapped",
);

const cooler = await place("Cooler", {
  kind: "fridge",
  template: "cooler_dual",
  slot_semantics: "depth",
  grid_rows: 8,
});
const zone = (zone_index, from_row, to_row, target_temp_c) => ({
  location_id: cooler?.id,
  household_id: h1,
  zone_index,
  from_row,
  to_row,
  purpose: "storage",
  target_temp_c,
});
check(
  "REST: a member cannot edit a template, an index or a zone directly",
  (await rest(one, "PATCH", `cellar_locations?id=eq.${cooler?.id}`, { template: "cooler_dual" }))
    .status === 403 &&
    (await rest(one, "PATCH", `bottles?id=eq.${b1?.id}`, { loc_index: 1 })).status === 403 &&
    (await rest(one, "POST", "cellar_location_zones", zone(1, 1, 8, 8))).status === 403,
);
const zones = await rest(writer, "POST", "cellar_location_zones", [
  zone(1, 1, 3, 8),
  zone(2, 4, 8, 12.5),
]);
check(
  "REST: two zones that split the shelves are written in one request",
  zones.status === 201,
  JSON.stringify(zones),
);
const gap = await rest(writer, "PATCH", `cellar_location_zones?id=eq.${zones.body[0]?.id}`, {
  to_row: 2,
});
const after = await rest(one, "GET", `cellar_location_zones?id=eq.${zones.body[0]?.id}`);
check(
  "REST: a zone edit that leaves a gap is refused when the request commits, and nothing of it stays",
  refusedWith(gap, "zones_not_a_split") && after.body[0]?.to_row === 3,
  JSON.stringify({ gap, after }),
);
const fewer = await rest(writer, "PATCH", `cellar_locations?id=eq.${cooler?.id}`, { grid_rows: 6 });
check(
  "REST: fewer shelves under zones that no longer fit is refused (what an older app would send)",
  refusedWith(fewer, "zones_not_a_split"),
  JSON.stringify(fewer),
);
check(
  "REST: shelves and zones change together through save_storage_layout",
  (await rpc(writer, "save_storage_layout", {
    p_household: h1,
    p_location: cooler?.id,
    p_kind: "fridge",
    p_template: "cooler_dual",
    p_slot_semantics: "depth",
    p_rows: 6,
    p_cols: 5,
    p_cell_capacity: 1,
    p_appearance: { v: 1, door: "glass" },
    p_zones: [
      { from_row: 1, to_row: 2, purpose: "serving", target_temp_c: 7 },
      { from_row: 3, to_row: 6, purpose: "storage", target_temp_c: 12 },
    ],
  })) === "saved",
);

check(
  "REST: another household reads none of our zones or places",
  (await rest(two, "GET", "cellar_location_zones?select=id")).body.length === 0 &&
    (await rest(two, "GET", `cellar_locations?id=eq.${cooler?.id}`)).body.length === 0,
);
check(
  "REST: layout and zone writes require the server",
  (
    await rest(two, "PATCH", `cellar_locations?id=eq.${cooler?.id}`, {
      template: "rack_generic",
      slot_semantics: "depth",
    })
  ).status === 403 &&
    (
      await rest(two, "PATCH", `cellar_location_zones?location_id=eq.${cooler?.id}`, {
        target_temp_c: 5,
      })
    ).status === 403 &&
    (await rest(two, "DELETE", `cellar_location_zones?location_id=eq.${cooler?.id}`)).status ===
      403,
);
check(
  "REST: ...cannot add a zone to our place, and cannot call the write functions",
  (await rest(two, "POST", "cellar_location_zones", zone(3, 7, 8, 5))).status >= 400 &&
    (
      await rpc(two, "save_storage_layout", {
        p_household: h1,
        p_location: cooler?.id,
        p_kind: "rack",
        p_template: null,
        p_slot_semantics: null,
        p_rows: 2,
        p_cols: 2,
        p_cell_capacity: 1,
        p_appearance: null,
        p_zones: [],
      })
    ).code === "42501" &&
    (
      await rpc(two, "swap_bottles_v2", {
        p_household: h1,
        p_a: b1?.id,
        p_a_location: rack?.id,
        p_a_row: 2,
        p_a_col: 2,
        p_a_index: 1,
        p_b: b2?.id,
        p_b_location: rack?.id,
        p_b_row: 3,
        p_b_col: 3,
        p_b_index: 1,
      })
    ).code === "42501",
);
check(
  "REST: anonymous reads no zones and calls none of the functions",
  !(await fetch(`${URL}/rest/v1/cellar_location_zones?select=id`, { headers: { apikey: ANON } }))
    .ok &&
    !(
      await fetch(`${URL}/rest/v1/rpc/swap_bottles_v2`, {
        method: "POST",
        headers: { apikey: ANON, "content-type": "application/json" },
        body: JSON.stringify({}),
      })
    ).ok,
);
check(
  "REST: no API role can switch depth on (the settings table is not exposed, even to the service role)",
  !(await admin("/rest/v1/cellar_settings?select=*")).ok,
);

// With depth switched on (by the database owner, as a later migration will): a writer that knows no index must
// never move a back bottle to a spot it did not name.
sql("update private.cellar_settings set depth_placement = true");
const deep = await place("Deep", {
  template: "rack_double_depth",
  slot_semantics: "depth",
  cell_capacity: 2,
});
const back = (
  await rest(writer, "POST", "bottles", {
    household_id: h1,
    vintage_id: vintage?.id,
    location_id: deep?.id,
    loc_row: 1,
    loc_col: 1,
    loc_index: 2,
  })
).body[0];
const front = (
  await rest(one, "POST", "bottles", {
    household_id: h1,
    vintage_id: vintage?.id,
    location_id: deep?.id,
    loc_row: 2,
    loc_col: 2,
  })
).body[0];
check(
  "REST: with depth on, a bottle can be put at the back of a cell",
  back?.loc_index === 2 && front?.loc_index === 1,
);
const blind = await rest(one, "PATCH", `bottles?id=eq.${back?.id}`, {
  location_id: deep?.id,
  loc_row: 3,
  loc_col: 3,
});
const still = (await rest(one, "GET", `bottles?id=eq.${back?.id}`)).body[0];
check(
  "REST: the app's move (no index) of a BACK bottle is refused, and the bottle is where it was",
  refusedWith(blind, "slot_index_ambiguous") &&
    still?.loc_row === 1 &&
    still?.loc_col === 1 &&
    still?.loc_index === 2,
  JSON.stringify({ blind, still }),
);
const many = await rest(one, "PATCH", `bottles?location_id=eq.${deep?.id}`, {
  location_id: rack?.id,
  loc_row: 5,
  loc_col: 4,
});
check(
  "REST: one request moving several bottles, a back one among them: refused whole",
  many.status >= 400 &&
    (await rest(one, "GET", `bottles?id=eq.${front?.id}`)).body[0]?.location_id === deep?.id,
  JSON.stringify(many),
);
check(
  "REST: the old swap answers stale for a back bottle; swap_bottles_v2 swaps it",
  (await rpc(one, "swap_bottles", {
    p_household: h1,
    p_a: back?.id,
    p_a_location: deep?.id,
    p_a_row: 1,
    p_a_col: 1,
    p_b: front?.id,
    p_b_location: deep?.id,
    p_b_row: 2,
    p_b_col: 2,
  })) === "stale" &&
    (await rpc(writer, "swap_bottles_v2", {
      p_household: h1,
      p_a: back?.id,
      p_a_location: deep?.id,
      p_a_row: 1,
      p_a_col: 1,
      p_a_index: 2,
      p_b: front?.id,
      p_b_location: deep?.id,
      p_b_row: 2,
      p_b_col: 2,
      p_b_index: 1,
    })) === "swapped" &&
    (await rest(one, "GET", `bottles?id=eq.${front?.id}`)).body[0]?.loc_index === 2,
);
check(
  "REST: a deep rack with bottles in it is not turned into bins",
  refusedWith(
    await rest(writer, "PATCH", `cellar_locations?id=eq.${deep?.id}`, {
      template: "diamond_bins",
      slot_semantics: "ordinal",
    }),
    "layout_semantics_change",
  ),
);
sql("update private.cellar_settings set depth_placement = false");

// ---- The Smart Cellar API's schema check (sprint 1C), against the real gateway and PostgREST ----------------------
// What the server asks to tell whether the database can be read and written in the new terms: zero-row
// reads of the new columns and table, and the data API's description of itself (never a call of the function that
// writes). Where the gateway does not describe the API to a member (hosted Supabase since 2026), the app says
// "unverified" and never "ready"; either answer is accepted here, and which one this stack gave is printed.
for (const [table, columns] of [
  ["cellar_locations", "template,cell_capacity,slot_semantics,appearance"],
  ["bottles", "loc_index"],
  ["cellar_location_zones", "id"],
]) {
  const probe = await asUser(one, `/rest/v1/${table}?select=${columns}&limit=0`);
  check(
    `schema check: ${table} (${columns}) can be read with zero rows`,
    probe.ok,
    String(probe.status),
  );
}
const described = await asUser(writer, "/rest/v1/", {
  headers: { accept: "application/openapi+json" },
});
const description = await json(described);
const LAYOUT_PARAMS = [
  "p_household",
  "p_location",
  "p_kind",
  "p_template",
  "p_slot_semantics",
  "p_rows",
  "p_cols",
  "p_cell_capacity",
  "p_appearance",
  "p_zones",
];
if (described.ok && description?.paths) {
  const fn = description.paths["/rpc/save_storage_layout"];
  // PostgREST 12 lists a function's parameters under GET too; 16 only in the body of POST (a volatile function)
  const names = new Set([
    ...(fn?.get?.parameters ?? []).map((p) => p.name),
    ...(fn?.post?.parameters ?? []).flatMap((p) => Object.keys(p?.schema?.properties ?? {})),
  ]);
  check(
    "schema check: described to the server, save_storage_layout is there with every parameter of 0045 (writes: ready)",
    LAYOUT_PARAMS.every((name) => names.has(name)),
    JSON.stringify([...names]),
  );
} else {
  check(
    "schema check: the gateway does not describe the data API to the server (writes: unverified, never ready)",
    [401, 403, 404].includes(described.status) || description?.code === "PGRST126",
    `${described.status} ${JSON.stringify(description).slice(0, 200)}`,
  );
}
console.log(`INFO  the data API's description, asked by the server: HTTP ${described.status}`);
// What a save on a database without 0045 meets: PostgREST refuses a function it cannot match before anything runs.
const unmatched = await json(
  await asUser(writer, "/rest/v1/rpc/save_storage_layout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ cellr_smoke_unmatched: true }),
  }),
);
check(
  "a function call PostgREST cannot match is refused as PGRST202 (the app says 'isn't set up', nothing runs)",
  unmatched?.code === "PGRST202",
  JSON.stringify(unmatched).slice(0, 200),
);
// "The step is not taken" is PGRST202 and nothing else (server/cellar/import-once.ts): a function that is not there
// gets that code, one that is there but misses something inside gets Postgres's own 42883 (further down).
const absent = await rpc(one, "smoke_never_made", { p_household: h1 });
check(
  "a function that is not there is PGRST202",
  absent?.code === "PGRST202",
  JSON.stringify(absent).slice(0, 200),
);

// ---- A Wijnkelder backup comes over once (0091), through PostgREST as a signed-in person -----------------------------
const say = (value) => JSON.stringify(value).slice(0, 300);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const NOTHING = {
  wines: 0,
  units: [],
  bottles: [],
  tastings: [],
  favorites: [],
  wishes: [],
  values: [],
};
const fileHash = (digit) => digit.repeat(64);
const bringOver = (u, digit, plan, key = randomUUID()) =>
  rpc(u, "import_wijnkelder_once", {
    p_household: h1,
    p_key: key,
    p_file_hash: fileHash(digit),
    p_seen: null,
    p_plan: plan,
  });

// 1. The largest import the app allows (IMPORT_LIMITS in packages/domain): 5000 bottles, 1000 of them opened, of 2500
//    wines in two vintages each, 200 racks, 10,000 tastings, 2500 wishes and 5000 own values, with long invented texts. The wines are
//    there already, as they are in the app: it finds or makes them before it calls the function.
sql(
  `insert into public.wines (producer_id, name, normalized_name, wine_type, country_code, owner_household_id) select '${producer?.id}', 'Invented Cuvee ' || n, '', 'red', 'FR', '${h1}' from generate_series(1, 2500) n`,
);
sql(
  `insert into public.wine_vintages (wine_id, year) select w.id, y from public.wines w, generate_series(2018, 2019) y where w.owner_household_id = '${h1}' and w.name like 'Invented Cuvee %'`,
);
/** What the planner knows of the tables the import touches: its time hangs on it. */
const known = () =>
  sql(
    "select string_agg(concat_ws(' ', c.relname, 'reltuples', c.reltuples, 'relpages', c.relpages, 'pages now', pg_relation_size(c.oid) / 8192, 'autovacuumed', coalesce(to_char(s.last_autovacuum, 'HH24:MI:SS'), 'never'), 'autoanalyzed', coalesce(to_char(s.last_autoanalyze, 'HH24:MI:SS'), 'never')), '; ' order by c.relname) from pg_class c join pg_stat_user_tables s on s.relid = c.oid where c.oid in ('public.bottles'::regclass, 'public.wines'::regclass, 'public.wine_vintages'::regclass)",
  );
// Here these two tables go from empty to thousands of rows in a moment. When autovacuum has just passed them empty, the
// planner plans for no rows, and the check of every row's wine (0074) reads a whole index: 7 seconds instead of 0.1. That
// is this test's own doing: a hosted database's wine tables are not empty. So the planner is told what is in them, as
// autoanalyze would in its own time. docs/MIGRATIONS.md §2l reads the same figures before a first import.
console.log(`INFO  the planner with the wines just made: ${known()}`);
sql("analyze public.wines, public.wine_vintages");
const invented = (what) =>
  sql(
    `select string_agg(${what}::text, ' ') from public.wines w join public.wine_vintages v on v.wine_id = w.id where w.owner_household_id = '${h1}' and w.name like 'Invented Cuvee %'`,
  ).split(" ");
const vintages = invented("v.id");
const wines = [...new Set(invented("w.id"))];
check(
  "(set-up) 2500 invented wines in two vintages each",
  wines.length === 2500 && vintages.length === 5000,
  `${wines.length} wines, ${vintages.length} vintages`,
);
const largest = {
  ...NOTHING,
  wines: 2500,
  favorites: wines.slice(0, 500),
  wishes: wines.map((wine_id, i) => ({
    wine_id,
    year: i % 2 ? 2020 : null,
    note: "An invented wish. ".repeat(15),
    max_price_cents: 4500,
  })),
  values: vintages.map((vintage_id, i) => ({ vintage_id, my_value_cents: 1000 + i })),
  units: Array.from({ length: 200 }, (_, i) => ({
    label: `Big ${i + 1}`,
    kind: "rack",
    rows: 4,
    cols: 5,
  })),
  bottles: Array.from({ length: 5000 }, (_, i) => ({
    vintage_id: vintages[i],
    format_ml: 750,
    ...(i < 4000
      ? {
          unit: Math.floor(i / 20),
          loc_row: Math.floor((i % 20) / 5) + 1,
          loc_col: (i % 5) + 1,
        }
      : { opened: true, opened_at: "2020-05-01T12:00:00Z" }),
    purchase_price_cents: 1250,
    currency: "EUR",
    purchased_at: "2019-06-12",
    purchased_from: "An invented shop",
    notes: `Bottle ${i}. ${"An invented note. ".repeat(15)}`,
  })),
  tastings: Array.from({ length: 10_000 }, (_, i) => ({
    vintage_id: vintages[(4000 + i) % 5000],
    bottle: i < 1000 ? 4000 + i : null,
    score: 8,
    note: "An invented note. ".repeat(15),
    tasted_at: "2020-05-01T12:00:00Z",
  })),
};
console.log(`INFO  the planner before the largest import: ${known()}`);
const started = Date.now();
const big = await bringOver(one, "a", largest);
const took = Date.now() - started;
const megabytes = (JSON.stringify(largest).length / 1024 / 1024).toFixed(1);
console.log(
  `INFO  5000 bottles, 200 racks, 10,000 tastings, 2500 wishes and 5000 values through the API (${megabytes} MB) took ${took} ms`,
);
console.log(`INFO  the planner after it: ${known()}`);
check(
  "REST: the largest import the app allows (5000 bottles, 200 racks, 10,000 tastings, 2500 wishes, 5000 values) comes in as the signed-in person",
  big?.status === "added" &&
    big.import?.counts?.bottles === 4000 &&
    big.import.counts.opened === 1000 &&
    big.import.counts.units === 200 &&
    big.import.counts.tastings === 10_000 &&
    big.import.counts.wishes === 2500 &&
    big.import.counts.values === 5000,
  say(big),
);
check(
  "REST: ...within a third of the 45 seconds the function gives itself",
  took < 15_000,
  `${took} ms`,
);

// A function that is there but misses one inside: not "the step is not taken" either. After the timed call, because it
// makes PostgREST read the schema again.
sql(
  "create function public.smoke_broken() returns void language plpgsql as 'begin perform private.smoke_gone(); end'; grant execute on function public.smoke_broken() to authenticated",
);
sql("notify pgrst, 'reload schema'");
let broken;
for (let tries = 0; tries < 20 && broken?.code !== "42883"; tries++) {
  if (tries) await new Promise((done) => setTimeout(done, 500)); // PostgREST reads the schema again in its own time
  broken = await rpc(one, "smoke_broken", {});
}
check(
  "a function that is there but misses one inside is 42883, not PGRST202",
  broken?.code === "42883",
  JSON.stringify(broken).slice(0, 200),
);
sql("drop function public.smoke_broken()");

// What comes before that call, finding or making the wines, is timed by
// apps/web/src/server/cellar/catalogue-groups.stack.test.ts.

// 2. The function's own time (45 s) counts, not the role's: with the role cut to 1 second, another slow call is
//    stopped and an import that has to wait 3 seconds for the one before it still comes in.
const roleTime = sql(
  "select coalesce((select split_part(c, '=', 2) from pg_roles, unnest(rolconfig) c where rolname = 'authenticated' and c like 'statement_timeout=%'), '')",
);
sql(
  "create function public.smoke_slow() returns text language sql as 'select pg_sleep(3)::text'; grant execute on function public.smoke_slow() to authenticated",
);
sql("alter role authenticated set statement_timeout = '1s'");
sql("notify pgrst, 'reload config'; notify pgrst, 'reload schema'");
let cut;
for (let tries = 0; tries < 20 && cut?.code !== "57014"; tries++) {
  if (tries) await pause(500); // PostgREST reads both again in its own time
  cut = await rpc(one, "smoke_slow", {});
}
check(
  "REST: (control) a call without a time of its own is stopped at the role's 1 second",
  cut?.code === "57014",
  say(cut),
);
const holder = spawn(
  "psql",
  [
    env.DB_URL,
    "-X",
    "-qtA",
    "-c",
    `select pg_advisory_xact_lock(hashtextextended('cellr.wijnkelder_import:${h1}', 0)); select pg_sleep(3)`,
  ],
  { env: { ...process.env, PGAPPNAME: "smoke_hold" }, stdio: "ignore" },
);
const released = new Promise((done) => holder.on("exit", done));
let held = "0";
for (let tries = 0; tries < 40 && held !== "1"; tries++) {
  held = sql(
    "select count(*) from pg_stat_activity where application_name = 'smoke_hold' and wait_event = 'PgSleep'",
  );
  if (held !== "1") await pause(50);
}
const waitedFrom = Date.now();
const late = await bringOver(one, "b", NOTHING);
const waited = Date.now() - waitedFrom;
await released;
check(
  "REST: ...an import that waits about 3 seconds comes in: the function's own setting counts, not the role's 1 second",
  held === "1" && late?.status === "added" && waited > 1500,
  `held ${held}, waited ${waited} ms, ${say(late)}`,
);
sql(
  roleTime
    ? `alter role authenticated set statement_timeout = '${roleTime}'`
    : "alter role authenticated reset statement_timeout",
);
sql("drop function public.smoke_slow()");
sql("notify pgrst, 'reload config'; notify pgrst, 'reload schema'");

// 3. (Before the deletion below.) The other person joins and brings a file over.
await rpc(two, "join_household", { p_code: await rpc(one, "create_invite", { p_household: h1 }) });
const theirKey = randomUUID();
const theirs = await bringOver(two, "c", NOTHING, theirKey);
check("REST: another member brings a file over", theirs?.status === "added", say(theirs));

// Account deletion: what the app's "delete my account" does with the service role.
const del = await admin(`/auth/v1/admin/users/${two.id}`, { method: "DELETE" });
check("the Auth admin API deletes a user", del.ok, String(del.status));
const again = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
  method: "POST",
  headers: { apikey: ANON, "content-type": "application/json" },
  body: JSON.stringify({ email: two.email, password: two.password }),
});
check("a deleted user can no longer sign in", !again.ok);
const kept = await rpc(one, "wijnkelder_import_lookup", {
  p_household: h1,
  p_key: theirKey,
  p_file_hash: null,
});
check(
  "the file they brought over is still known in the household, with nothing of them in it",
  kept?.key?.mine === false &&
    sql(`select count(*) from private.wijnkelder_imports r where r::text like '%${two.id}%'`) ===
      "0" &&
    sql(`select count(*) from private.wijnkelder_imports where key = '${theirKey}'`) === "1",
  say(kept),
);

await admin(`/auth/v1/admin/users/${one.id}`, { method: "DELETE" });
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
