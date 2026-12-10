// The restore scenario's steps that go through the app's own doors (data API, Storage API, Auth admin API), called by
// restore.sh. Prints counts, hashes and PASS/FAIL only.
//   node scenario.mjs after            (b) what people do AFTER the restore point, as the app does it
//   node scenario.mjs purge-storage    (d) every stored file of the target deleted through the Storage API: the files
//                                          half of "a new project": the database restore brings rows, no bytes
//   node scenario.mjs fingerprint      a hash of the state the replay decides (accounts, households, files' rows,
//                                      photos, bottles, profiles, memberships, requests, history, invitations)
//   node scenario.mjs kept             a hash of what must be KEPT: the pilot members' own data
//   node scenario.mjs storage-check    (g) every kept file back with its exact bytes; every deleted one absent
//   node scenario.mjs assert           (g) the people-level assertions, against the restore point's counts
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  WORK,
  asUser,
  check,
  download,
  jpeg,
  lit,
  loadFiles,
  loadPeople,
  record,
  removeFiles,
  rpc,
  saveFiles,
  service,
  serviceRpc,
  sha256,
  sql,
  upload,
} from "./common.mjs";

const STEP = "restore";
const { people, pilotRack, scenarioRack } = loadPeople();
const P = (n) => people[n];
const ids = (ns) => ns.map((n) => `${lit(P(n).id)}::uuid`).join(", ");
const BASE = path.join(WORK, "restore", "baseline.json");

async function rest(u, method, p, body) {
  const r = await asUser(u, `/rest/v1/${p}`, {
    method,
    headers: { prefer: "return=representation" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${p.split("?")[0]}: HTTP ${r.status} ${data?.code ?? ""}`);
  return data;
}
const outcome = (o, want, what) => {
  if (o?.outcome !== want) throw new Error(`${what}: ${o?.outcome ?? "no outcome"}`);
  return o;
};

async function after() {
  const files = loadFiles();
  const admin = P(0).id;
  // Person 4 deletes the account, as the app does it (server/account/service.ts): the photos of the household they
  // are alone in, that household, then the sign-in (Auth admin API).
  const u4 = P(4);
  const paths = (
    await rest(
      u4,
      "GET",
      `bottle_images?select=original_path,web_path,texture_path&household_id=eq.${u4.household}`,
    )
  )
    .flatMap((r) => [r.original_path, r.web_path, r.texture_path])
    .filter(Boolean);
  await removeFiles(u4, "bottle-images", paths);
  if ((await rest(u4, "DELETE", `households?id=eq.${u4.household}`)).length !== 1)
    throw new Error("household not deleted");
  const del = await service(`/auth/v1/admin/users/${u4.id}`, { method: "DELETE" });
  if (!del.ok) throw new Error(`account deletion: HTTP ${del.status}`);

  // Person 10 deletes a bottle photo (its label picture with it), removes the avatar, and replaces the label picture
  // of another photo (a new file; the old one goes).
  const u10 = P(10);
  await rest(u10, "PATCH", `bottles?id=eq.${u10.rackBottle}`, { front_image_id: null });
  await rest(u10, "DELETE", `bottle_images?id=eq.${u10.frontPhoto.id}`);
  await removeFiles(u10, "bottle-images", [u10.frontPhoto.original, u10.frontPhoto.texture]);
  await rest(u10, "PATCH", `profiles?id=eq.${u10.id}`, { avatar_path: null });
  await removeFiles(u10, "user-avatars", [`${u10.id}/avatar.jpg`]);
  const fresh = `${u10.household}/${crypto.randomUUID()}.jpg`;
  const bytes = jpeg();
  await upload(u10, "bottle-images", fresh, bytes);
  files.push({
    bucket: "bottle-images",
    key: fresh,
    sha256: sha256(bytes),
    size: bytes.length,
    fate: "uploaded-after",
    n: 10,
  });
  await rest(u10, "PATCH", `bottle_images?id=eq.${u10.backPhoto.id}`, { texture_path: fresh });
  await removeFiles(u10, "bottle-images", [u10.backPhoto.texture]);

  // Departures: 5 leaves; 8 is removed by the operator (System › Privacy, service role); 9 leaves and is asked back.
  outcome(await rpc(P(5), "shared_rack_leave", { p_rack: scenarioRack }), "left", "leave");
  outcome(
    await serviceRpc("admin_shared_rack_remove_person", { p_admin: admin, p_person: P(8).id }),
    "removed",
    "operator removal",
  );
  outcome(await rpc(P(9), "shared_rack_leave", { p_rack: scenarioRack }), "left", "leave");
  const inv = outcome(
    await rpc(P(2), "shared_rack_invite", { p_rack: scenarioRack, p_user: P(9).id }),
    "invited",
    "invite back",
  );
  outcome(
    await rpc(P(9), "shared_rack_respond_invitation", {
      p_invitation: inv.invitation_id,
      p_accept: true,
    }),
    "accepted",
    "accept",
  );

  // Privacy requests, as System › Privacy takes them (the admin portal's service-role functions):
  const open = async (n, kind, receivedAt = new Date()) =>
    outcome(
      await serviceRpc("admin_shared_rack_request_open", {
        p_admin: admin,
        p_person: P(n).id,
        p_kind: kind,
        p_received_at: receivedAt.toISOString(),
      }),
      "opened",
      "request open",
    ).id;
  const step = async (fn, args, want) =>
    outcome(await serviceRpc(fn, { p_admin: admin, ...args }), want, fn);
  // 6: an erasure, verified, granted and closed: EXECUTED
  const q6 = await open(6, "erasure");
  await step("admin_shared_rack_request_verify", { p_request: q6 }, "verified");
  await step("admin_shared_rack_request_decide", { p_request: q6, p_grant: true }, "granted");
  await step("admin_shared_rack_request_close", { p_request: q6 }, "closed");
  // 7: an erasure REFUSED: it must never be applied
  const q7 = await open(7, "erasure");
  await step("admin_shared_rack_request_decide", { p_request: q7, p_grant: false }, "refused");
  // 3: an access request received 20 days ago and extended in time; by the replay its date has passed (moved back
  // 15 days by hand, as scripts/db-restore-privacy-replay.sh does): EXPIRED for the register, left to the operator
  const q3 = await open(3, "access", new Date(Date.now() - 20 * 86400_000));
  await step(
    "admin_shared_rack_request_extend",
    { p_request: q3, p_reason: "complexity", p_months: 2 },
    "extended",
  );
  sql(`begin;
       set local session_replication_role = replica;
       update private.shared_rack_privacy_requests
          set received_at = received_at - interval '15 days', due_at = due_at - interval '15 days',
              extended_to = extended_to - interval '15 days'
        where id = ${lit(q3)};
       commit;`);

  // 11 withdraws the consent of a bottle-library contribution; the app's server removes the returned files.
  const w = await rpc(P(11), "withdraw_bottle_photos", { p_submission_id: P(11).submission });
  await removeFiles(null, "bottle-submissions", w.paths);

  saveFiles(files);
  record(
    STEP,
    "(b) after the restore point, through the app's doors",
    "INFO",
    "1 account deleted, 1 photo + 1 avatar deleted, 1 label picture replaced, 2 departures + 1 leave-and-rejoin, " +
      "erasure granted+closed, erasure refused, access request extended then past its date, 1 consent withdrawn",
  );
}

/** Every stored file of every bucket deleted through the Storage API (rows and bytes): a project with no files yet. */
async function purgeStorage() {
  const buckets = await (await service("/storage/v1/bucket")).json();
  let n = 0;
  for (const b of buckets) {
    const keys = [];
    const walk = async (prefix) => {
      for (let offset = 0; ; offset += 1000) {
        const r = await service(`/storage/v1/object/list/${b.id}`, {
          method: "POST",
          body: JSON.stringify({
            prefix,
            limit: 1000,
            offset,
            sortBy: { column: "name", order: "asc" },
          }),
        });
        const items = await r.json();
        if (!r.ok) throw new Error(`listing a bucket: HTTP ${r.status}`);
        for (const it of items)
          if (it.id === null) await walk(`${prefix}${it.name}/`);
          else keys.push(`${prefix}${it.name}`);
        if (items.length < 1000) break;
      }
    };
    await walk("");
    for (let i = 0; i < keys.length; i += 100)
      await removeFiles(null, b.id, keys.slice(i, i + 100));
    n += keys.length;
  }
  const left = sql("select count(*) from storage.objects");
  check(
    STEP,
    "(d) every stored file deleted through the Storage API (a new project has no files yet)",
    left === "0",
    `${n} files in ${buckets.length} buckets`,
  );
}

function fingerprint() {
  const v = sql(`select count(*) || ' ' || md5(string_agg(x, E'\\n' order by x)) from (
    select 'u ' || id from auth.users
    union all select 'h ' || id from public.households
    union all select 'o ' || bucket_id || ' ' || name from storage.objects
    union all select concat_ws(' ', 'i', id, original_path, coalesce(web_path, '-'), coalesce(texture_path, '-')) from public.bottle_images
    union all select concat_ws(' ', 'b', id, household_id, status, coalesce(front_image_id::text, '-'), coalesce(back_image_id::text, '-')) from public.bottles
    union all select concat_ws(' ', 'p', id, coalesce(avatar_path, '-'), coalesce(display_name, '-')) from public.profiles
    union all select concat_ws(' ', 'm', rack_id, user_id, status, role, joined_at::date, coalesce(ended_at::date::text, '-'),
                               coalesce(ended_by::text, '-'), coalesce(invited_by::text, '-')) from private.shared_rack_members
    union all select concat_ws(' ', 'q', user_id, kind, coalesce(rack_id::text, '-'), status, received_at, extended_to is null,
                               identity_verified_at is null, decided_at is null, closed_at is null) from private.shared_rack_privacy_requests
    union all select concat_ws(' ', 'e', rack_id, event_type, coalesce(actor_id::text, '-'), coalesce(owner_id::text, '-'),
                               coalesce(subject_id::text, '-'), coalesce(actor_name, '-'), coalesce(owner_name, '-'),
                               coalesce(subject_name, '-'), coalesce(bottle_id::text, '-'), coalesce(placement_id::text, '-'),
                               occurred_at::date) from private.shared_rack_events
    union all select concat_ws(' ', 'v', id, status, coalesce(invited_by::text, '-')) from private.shared_rack_invitations) s(x)`);
  console.log(v);
}

function kept() {
  const h = `(select household_id from public.household_members where user_id in (${ids([1, 2, 3])}))`;
  const v = sql(`select count(*) || ' ' || md5(string_agg(x, E'\\n' order by x)) from (
    select concat_ws(' ', 'b', id, vintage_id, status, coalesce(front_image_id::text, '-'), coalesce(back_image_id::text, '-'))
      from public.bottles where household_id in ${h}
    union all select concat_ws(' ', 'i', id, side, original_path, coalesce(web_path, '-'), coalesce(texture_path, '-'))
      from public.bottle_images where household_id in ${h}
    union all select concat_ws(' ', 'o', bucket_id, name) from storage.objects
      where split_part(name, '/', 1) in (select household_id::text from ${h} x union select unnest(array[${ids([1, 2, 3])}])::text)
    union all select concat_ws(' ', 'p', id, display_name, coalesce(avatar_path, '-')) from public.profiles where id in (${ids([1, 2, 3])})
    union all select concat_ws(' ', 'h', id, name) from public.households where id in ${h}
    union all select concat_ws(' ', 'm', rack_id, user_id, status, role, joined_at) from private.shared_rack_members
      where rack_id = ${lit(pilotRack)}
    union all select concat_ws(' ', 'e', id, actor_id, owner_id, subject_id, occurred_at) from private.shared_rack_events
      where rack_id = ${lit(pilotRack)}) s(x)`);
  console.log(v);
}

async function storageCheck() {
  const files = loadFiles();
  const keptFates = new Set(["kept", "kept-original"]);
  let keptOk = 0;
  let keptBad = 0;
  let goneOk = 0;
  let goneBad = 0;
  for (const f of files) {
    const bytes = await download(f.bucket, f.key);
    if (keptFates.has(f.fate)) {
      if (bytes && sha256(bytes) === f.sha256) keptOk++;
      else keptBad++;
    } else if (bytes === null) goneOk++;
    else goneBad++;
  }
  check(
    STEP,
    "(g) every kept file is back with its exact bytes (sha256)",
    keptBad === 0 && keptOk > 0,
    `${keptOk} kept, ${keptBad} wrong or missing`,
  );
  check(
    STEP,
    "(g) no deleted file came back (account, photo, label picture, avatar, withdrawn consent, upload after the point)",
    goneBad === 0 && goneOk > 0,
    `${goneOk} absent, ${goneBad} back`,
  );
}

function assertPeople() {
  const base = JSON.parse(readFileSync(BASE, "utf8"));
  const q = (s) => sql(s);
  const named = (n, rack) =>
    q(
      `select count(*) from private.shared_rack_events where rack_id = ${lit(rack)} and ${lit(P(n).id)} in (actor_id, owner_id, subject_id)`,
    );
  const active = (n) =>
    q(
      `select count(*) from private.shared_rack_members where rack_id = ${lit(scenarioRack)} and user_id = ${lit(P(n).id)} and status = 'active'`,
    );
  const req = (n) =>
    q(
      `select coalesce(string_agg(kind || ':' || status || ':' || (extended_to is null), ','), '-') from private.shared_rack_privacy_requests where user_id = ${lit(P(n).id)}`,
    );

  check(
    STEP,
    "(g) deleted account stays deleted (account, household)",
    q(`select count(*) from auth.users where id = ${lit(P(4).id)}`) === "0" &&
      q(`select count(*) from public.households where id = ${lit(P(4).household)}`) === "0",
  );
  check(
    STEP,
    "(g) deleted photo and avatar stay deleted; the replaced label picture is not named",
    q(`select count(*) from public.bottle_images where id = ${lit(P(10).frontPhoto.id)}`) === "0" &&
      q(`select front_image_id is null from public.bottles where id = ${lit(P(10).rackBottle)}`) ===
        "t" &&
      q(`select avatar_path is null from public.profiles where id = ${lit(P(10).id)}`) === "t" &&
      q(
        `select texture_path is null and original_path is not null from public.bottle_images where id = ${lit(P(10).backPhoto.id)}`,
      ) === "t",
  );
  const left5 = named(5, scenarioRack);
  const left8 = named(8, scenarioRack);
  check(
    STEP,
    "(g) departures stay departures: not members, and the rack's history no longer names them",
    active(5) === "0" && active(8) === "0" && left5 === "0" && left8 === "0",
    `lines naming them: ${left5} and ${left8} (at the restore point: ${base.named5} and ${base.named8})`,
  );
  check(STEP, "(g) the one who left and came back is a member again", active(9) === "1");
  const n6 = named(6, scenarioRack);
  check(
    STEP,
    "(g) the executed erasure stays executed: closed, and no line names the person",
    req(6) === "erasure:closed:true" && n6 === "0",
    `lines naming them: ${n6} (at the restore point: ${base.named6})`,
  );
  const n7 = named(7, scenarioRack);
  check(
    STEP,
    "(g) the REFUSED erasure was not applied: refused, and the person's lines are all still there",
    req(7) === "erasure:refused:true" && n7 === base.named7 && Number(n7) > 0,
    `${n7} lines, as at the restore point`,
  );
  check(
    STEP,
    "(g) the request whose extension EXPIRED was not forced: open, without the extension (left to the operator)",
    req(3) === "access:open:true",
  );
  const sub = q(
    `select count(*) from public.bottle_photo_submissions where id = ${lit(P(11).submission)}`,
  );
  const subFile = q(
    `select count(*) from storage.objects where bucket_id = 'bottle-submissions' and name like ${lit(`${P(11).id}/%`)}`,
  );
  check(STEP, "(g) the withdrawn consent's photo file stays deleted", subFile === "0");
  record(
    STEP,
    "(g) the withdrawn contribution's ROW is back (BACKUP-RECOVERY §7.6 residual risk: bottle_photo_submissions is not replayed)",
    sub === "1" ? "RESIDUAL" : "PASS",
    `${sub} row, naming a file that is not restored`,
  );
}

const cmd = process.argv[2];
if (cmd === "after") await after();
else if (cmd === "purge-storage") await purgeStorage();
else if (cmd === "fingerprint") fingerprint();
else if (cmd === "kept") kept();
else if (cmd === "storage-check") await storageCheck();
else if (cmd === "assert") assertPeople();
else if (cmd === "baseline") {
  const named = (n) =>
    sql(
      `select count(*) from private.shared_rack_events where rack_id = ${lit(scenarioRack)} and ${lit(P(n).id)} in (actor_id, owner_id, subject_id)`,
    );
  writeFileSync(
    BASE,
    JSON.stringify({ named5: named(5), named6: named(6), named7: named(7), named8: named(8) }),
    { mode: 0o600 },
  );
} else
  throw new Error(
    "usage: node scenario.mjs after|purge-storage|fingerprint|kept|storage-check|assert|baseline",
  );
