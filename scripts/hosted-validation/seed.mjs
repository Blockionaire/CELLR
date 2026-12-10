// Step 4 · seed. Synthetic people and their data on the throwaway project, the way the app makes them:
//   - 12 accounts validation-0..11@example.test through the Auth admin API (service key), each signed in once;
//   - a household each (create_household, as the person); one wine; bottles; photos and avatars uploaded to Storage as
//     the person, with their rows; one bottle-library contribution with consent (submit_bottle_photos);
//   - the PILOT rack of three members (1, 2, 3) and the SCENARIO rack (2 owns it; 3-11 join), every invitation
//     answered and every bottle placed through the app's functions, as the person;
//   - 100,000 history lines in the pilot rack, 80,000 of them naming member 1, inserted in bulk as the export-pages
//     test does (supabase/tests/99_shared_racks_export_pages.test.sql);
//   - the pilot members' ids written to public.__validation_tmp_marker, for the owner's own tools. Never printed.
// People: 0 admin (privacy requests) · 1-3 pilot · 4 deletes the account · 5 leaves · 6 erasure granted · 7 erasure
// refused · 8 removed by the operator · 9 leaves and comes back · 10 deletes photos and the avatar · 11 withdraws
// consent. Counts only in the output.
import { randomUUID } from "node:crypto";
import {
  check,
  email,
  jpeg,
  lit,
  password,
  record,
  removeFiles,
  rpc,
  saveFiles,
  savePeople,
  service,
  sha256,
  signIn,
  sql,
  upload,
} from "./common.mjs";

const STEP = "seed";
const N = 12;
const HISTORY = 100_000; // of which 80,000 name member 1
const t0 = Date.now();

// ---- a run before this one: its people go first (their files, households and accounts), as an account deletion does
const earlier = Number(
  sql(`select count(*) from auth.users where email like 'validation-%@example.test'`),
);
if (earlier > 0) {
  const objects = sql(`select o.bucket_id || '|' || o.name from storage.objects o
     where o.owner in (select id from auth.users where email like 'validation-%@example.test')
        or split_part(o.name, '/', 1) in (
             select m.household_id::text from public.household_members m join auth.users u on u.id = m.user_id
              where u.email like 'validation-%@example.test'
             union select id::text from auth.users where email like 'validation-%@example.test')`)
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("|"));
  const byBucket = new Map();
  for (const [b, k] of objects) byBucket.set(b, [...(byBucket.get(b) ?? []), k]);
  for (const [b, keys] of byBucket)
    for (let i = 0; i < keys.length; i += 100) await removeFiles(null, b, keys.slice(i, i + 100));
  sql(`delete from public.households h where exists (select 1 from public.household_members m
         join auth.users u on u.id = m.user_id where m.household_id = h.id and u.email like 'validation-%@example.test')`);
  const ids = sql(`select id from auth.users where email like 'validation-%@example.test'`)
    .split("\n")
    .filter(Boolean);
  for (const id of ids) {
    const r = await service(`/auth/v1/admin/users/${id}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`removing an earlier run's account: HTTP ${r.status}`);
  }
  record(
    STEP,
    "an earlier run's synthetic people removed first",
    "INFO",
    `${earlier} accounts, ${objects.length} files`,
  );
}

// ---- accounts ------------------------------------------------------------------------------------------------------
for (let n = 0; n < N; n++) {
  const r = await service("/auth/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({ email: email(n), password: password(), email_confirm: true }),
  });
  if (!r.ok) throw new Error(`creating synthetic account ${n}: HTTP ${r.status}`);
}
const people = [];
for (let n = 0; n < N; n++) people.push(await signIn(n));
check(
  STEP,
  "synthetic accounts created (Auth admin API) and signed in",
  people.length === N,
  `${N} accounts`,
);

// established accounts with a display name (the rack names people by it), as the suite's test.mk_users makes them
sql(
  `update auth.users set created_at = now() - interval '30 days' where email like 'validation-%@example.test'`,
);
sql(`update public.profiles p set display_name = 'HV Person ' || substring(u.email from 'validation-([0-9]+)@')
       from auth.users u where u.id = p.id and u.email like 'validation-%@example.test'`);

// ---- households, a wine, bottles -----------------------------------------------------------------------------------
for (const p of people.slice(1))
  p.household = await rpc(p, "create_household", { p_name: `HV Home ${p.n}` });
const vintage = sql(`with pr as (insert into public.producers (name, status, origin)
                                 values ('HV Synthetic Estate ' || gen_random_uuid(), 'canonical', 'verified') returning id),
                         w as (insert into public.wines (producer_id, name, wine_type, status, origin)
                               select id, 'HV Synthetic Red', 'red', 'canonical', 'verified' from pr returning id)
                    insert into public.wine_vintages (wine_id, year) select id, 2019 from w returning id`);
const bottle = (p) =>
  sql(
    `insert into public.bottles (household_id, vintage_id) values (${lit(p.household)}, ${lit(vintage)}) returning id`,
  );
for (const p of people.slice(1)) {
  p.rackBottle = bottle(p); // the bottle this person puts in a rack
  if (p.n <= 3) p.pilotBottle = bottle(p);
}
const p10 = people[10];
p10.backBottle = bottle(p10); // its back photo's label picture is replaced after the restore point

// ---- stored files and their rows (keys as the app makes them: <household>/<uuid>.jpg, <user>/avatar.jpg) ------------
const files = [];
async function put(p, bucket, folder, fate, asServer = false) {
  const key = `${folder}/${randomUUID()}.jpg`;
  const bytes = jpeg();
  await upload(asServer ? null : p, bucket, key, bytes);
  files.push({ bucket, key, sha256: sha256(bytes), size: bytes.length, fate, n: p.n });
  return key;
}
async function photo(p, bottleId, side, withTexture, fate) {
  const original = await put(p, "bottle-images", p.household, fate);
  const texture = withTexture ? await put(p, "bottle-images", p.household, fate) : null;
  const id =
    sql(`insert into public.bottle_images (household_id, side, original_path, texture_path, created_by)
                  values (${lit(p.household)}, ${lit(side)}, ${lit(original)}, ${texture ? lit(texture) : "null"},
                          ${lit(p.id)}) returning id`);
  sql(`update public.bottles set ${side}_image_id = ${lit(id)} where id = ${lit(bottleId)}`);
  return { id, original, texture };
}
for (const p of people.slice(1, 4)) await photo(p, p.pilotBottle, "front", p.n === 2, "kept");
await photo(people[4], people[4].rackBottle, "front", false, "account-deleted");
p10.frontPhoto = await photo(p10, p10.rackBottle, "front", true, "photo-deleted");
p10.backPhoto = await photo(p10, p10.backBottle, "back", true, "kept-original");
files.find((f) => f.key === p10.backPhoto.texture).fate = "texture-replaced";
for (const p of [people[1], p10]) {
  const key = `${p.id}/avatar.jpg`;
  const bytes = jpeg();
  await upload(p, "user-avatars", key, bytes);
  files.push({
    bucket: "user-avatars",
    key,
    sha256: sha256(bytes),
    size: bytes.length,
    fate: p.n === 1 ? "kept" : "avatar-removed",
    n: p.n,
  });
  sql(`update public.profiles set avatar_path = ${lit(key)} where id = ${lit(p.id)}`);
}
// a bottle-library contribution with consent (withdrawn after the restore point); its photo is stored by the app's
// server (the bucket has no policy for signed-in people), then sent as the person
const p11 = people[11];
const subKey = await put(p11, "bottle-submissions", p11.id, "consent-withdrawn", true);
p11.submission = (
  await rpc(p11, "submit_bottle_photos", {
    p_vintage_id: vintage,
    p_photos: [{ path: subKey, width: 640, height: 960 }],
    p_consent: true,
  })
)?.id;
check(
  STEP,
  "photos, label pictures, avatars and a contribution with consent uploaded",
  Boolean(p11.submission),
  `${files.length} files, ${files.reduce((s, f) => s + f.size, 0)} bytes`,
);

// ---- the two racks, through the app's functions ----------------------------------------------------------------------
async function makeRack(owner, name, rows, cols) {
  const made = await rpc(owner, "shared_rack_create", {
    p_name: name,
    p_kind: "rack",
    p_template: "rack_classic",
    p_slot_semantics: "depth",
    p_rows: rows,
    p_cols: cols,
    p_cell_capacity: 1,
    p_appearance: null,
  });
  if (made?.outcome !== "created") throw new Error(`shared_rack_create: ${made?.outcome}`);
  return made.rack_id;
}
async function join(owner, rack, p) {
  const inv = await rpc(owner, "shared_rack_invite", { p_rack: rack, p_user: p.id });
  if (inv?.outcome !== "invited") throw new Error(`shared_rack_invite: ${inv?.outcome}`);
  const ans = await rpc(p, "shared_rack_respond_invitation", {
    p_invitation: inv.invitation_id,
    p_accept: true,
  });
  if (ans?.outcome !== "accepted")
    throw new Error(`shared_rack_respond_invitation: ${ans?.outcome}`);
}
async function place(p, rack, bottleId, k, cols) {
  const r = await rpc(p, "shared_rack_place", {
    p_rack: rack,
    p_bottle: bottleId,
    p_row: 1 + Math.floor(k / cols),
    p_col: 1 + (k % cols),
    p_index: 1,
  });
  if (r?.outcome !== "placed") throw new Error(`shared_rack_place: ${r?.outcome}`);
}
const [pilot1, pilot2, pilot3] = people.slice(1, 4);
const pilotRack = await makeRack(pilot1, "HV Pilot rack", 4, 5);
for (const p of [pilot2, pilot3]) await join(pilot1, pilotRack, p);
for (const [k, p] of [pilot1, pilot2, pilot3].entries())
  await place(p, pilotRack, p.pilotBottle, k, 5);
const scenarioRack = await makeRack(pilot2, "HV Scenario rack", 4, 5);
for (const p of people.slice(3)) await join(pilot2, scenarioRack, p);
for (const [k, p] of people.slice(2).entries()) await place(p, scenarioRack, p.rackBottle, k, 5);
const members =
  sql(`select count(*) filter (where rack_id = ${lit(pilotRack)}) || ' ' || count(*) filter (where rack_id = ${lit(scenarioRack)})
                       from private.shared_rack_members where status = 'active'`);
check(
  STEP,
  "pilot rack of three members and scenario rack of ten, every bottle placed (app functions)",
  members === "3 10",
  `active members ${members.replace(" ", " / ")}`,
);

// ---- 100,000 history lines in the pilot rack, 80,000 naming member 1 (bulk, as the export-pages test) ---------------
const ti = Date.now();
sql(`insert into private.shared_rack_events
       (rack_id, event_type, occurred_at, actor_id, actor_name, owner_id, owner_name, subject_id, subject_name,
        from_row, from_col, from_index, to_row, to_col, to_index)
     select ${lit(pilotRack)}, 'bottle_moved', date_trunc('minute', now()) - interval '3 days' + make_interval(secs => i),
            case when i % 5 = 1 then ${lit(pilot1.id)}::uuid else ${lit(pilot2.id)}::uuid end,
            case when i % 5 = 1 then 'HV Person 1' else 'HV Person 2' end,
            case when i % 5 in (1, 2) then ${lit(pilot1.id)}::uuid else ${lit(pilot3.id)}::uuid end,
            case when i % 5 in (1, 2) then 'HV Person 1' else 'HV Person 3' end,
            case when i % 5 in (3, 4) then ${lit(pilot1.id)}::uuid end,
            case when i % 5 in (3, 4) then 'HV Person 1' end,
            1, 1, 1, 1, 2, 1
       from generate_series(1, ${HISTORY}) i`);
sql("analyze private.shared_rack_events");
const lines = sql(`select count(*) from private.shared_rack_events
                    where ${lit(pilot1.id)} in (actor_id, owner_id, subject_id)`);
check(
  STEP,
  "history lines naming pilot member 1 (bulk insert)",
  Number(lines) >= 80_000,
  `${lines} lines of ${sql(`select count(*) from private.shared_rack_events where rack_id = ${lit(pilotRack)}`)} in the rack, ${((Date.now() - ti) / 1000).toFixed(1)} s`,
);

// ---- the pilot ids, for the owner's tools only ------------------------------------------------------------------------
sql(
  `update public.__validation_tmp_marker set pilot_user_ids = array[${[pilot1, pilot2, pilot3].map((p) => `${lit(p.id)}::uuid`).join(", ")}]`,
);
check(
  STEP,
  "pilot ids written to public.__validation_tmp_marker (not printed)",
  sql("select cardinality(pilot_user_ids) from public.__validation_tmp_marker") === "3",
);

savePeople({ people, pilotRack, scenarioRack, vintage });
saveFiles(files);
record(STEP, "seed duration", "INFO", `${((Date.now() - t0) / 1000).toFixed(1)} s`);
