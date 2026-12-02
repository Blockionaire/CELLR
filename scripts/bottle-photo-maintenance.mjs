// Maintenance of the raw bottle photos (bucket "bottle-submissions"). Run by hand; nothing schedules it.
// What it does and why: docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md (sections 10 to 12).
//
//   node scripts/bottle-photo-maintenance.mjs                       dry run: counts, removes nothing
//   node scripts/bottle-photo-maintenance.mjs --preview 90,30       dry run, plus: how many WOULD be due with
//                                                                   90 days (rejected) and 30 days (published)
//   node scripts/bottle-photo-maintenance.mjs --apply --confirm <project ref>
//
// --apply removes: (1) the raw photos past a retention period, ONLY if the database holds one (as shipped it holds
// none: private.bottle_photo_settings, both NULL, and this script cannot set it); (2) files no row names that are
// older than the grace period (--grace-hours, default 24, at least 1). Removal cannot be undone.
//
// The service-role key is never an argument: CELLR_MAINT_SUPABASE_URL and CELLR_MAINT_SERVICE_KEY in the environment.
// Needs Node 22.18+ (it loads the TypeScript module the tests cover). NOT run against real Supabase Storage yet.
import { parseArgs } from "node:util";
import {
  purgeExpiredRaws,
  sweepOrphanPhotos,
} from "../apps/web/src/server/bottle-library/maintenance.ts";

const BUCKET = "bottle-submissions";
const { values } = parseArgs({
  options: {
    apply: { type: "boolean", default: false },
    confirm: { type: "string" },
    preview: { type: "string" },
    "grace-hours": { type: "string" },
    "skip-sweep": { type: "boolean", default: false },
    "skip-retention": { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});
const usage = (message) => {
  console.error(message);
  console.error("See the top of scripts/bottle-photo-maintenance.mjs for usage.");
  process.exit(2);
};
if (values.help) usage("Bottle photo maintenance.");

const url = (process.env.CELLR_MAINT_SUPABASE_URL ?? "").replace(/\/+$/, "");
const key = process.env.CELLR_MAINT_SERVICE_KEY ?? "";
if (!/^https?:\/\/[^/]+$/.test(url) || !key)
  usage("Set CELLR_MAINT_SUPABASE_URL and CELLR_MAINT_SERVICE_KEY (the key is never an argument).");
// the project the URL points at, to be typed again before anything is removed
const ref = new URL(url).hostname.split(".")[0];
if (values.apply && values.confirm !== ref)
  usage(`--apply removes files for good. Repeat the project it is for: --confirm ${ref}`);

const graceHours = values["grace-hours"] === undefined ? undefined : Number(values["grace-hours"]);
let preview;
if (values.preview !== undefined) {
  const days = values.preview.split(",").map((d) => (d === "" || d === "-" ? null : Number(d)));
  if (days.length !== 2 || days.some((d) => d !== null && !(Number.isInteger(d) && d >= 7)))
    usage(
      "--preview takes two periods in days, each at least 7 or '-': rejected,published (e.g. 90,30)",
    );
  preview = { rejectedDays: days[0], publishedDays: days[1] };
}

const headers = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
const call = async (path, init) => {
  try {
    const response = await fetch(`${url}${path}`, { ...init, headers });
    const body = await response.json().catch(() => null);
    return response.ok
      ? { data: body, error: null }
      : {
          data: null,
          error: { message: `${response.status} ${body?.message ?? body?.error ?? ""}`.trim() },
        };
  } catch (error) {
    // unreachable: an answer like any other failure, so the module stops and says so
    return {
      data: null,
      error: { message: `not reachable (${error?.cause?.message ?? error?.message ?? "network"})` },
    };
  }
};
const rpc = async (fn, args) => {
  const { data, error } = await call(`/rest/v1/rpc/${fn}`, {
    method: "POST",
    body: JSON.stringify(args),
  });
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
};

/** The bucket through the Storage API, in the shape the maintenance module asks for. */
const store = {
  list: (path, { limit, offset }) =>
    call(`/storage/v1/object/list/${BUCKET}`, {
      method: "POST",
      body: JSON.stringify({
        prefix: path,
        limit,
        offset,
        sortBy: { column: "name", order: "asc" },
      }),
    }),
  remove: async (paths) => {
    const { error } = await call(`/storage/v1/object/${BUCKET}`, {
      method: "DELETE",
      body: JSON.stringify({ prefixes: paths }),
    });
    return { error };
  },
};
const db = {
  namedPaths: async (userId) => {
    const paths = await rpc("bottle_photo_paths_of", { p_user: userId });
    return Array.isArray(paths) ? paths.map(String) : null;
  },
  retentionReport: (rejectedDays, publishedDays) =>
    rpc("bottle_photo_retention_report", {
      p_rejected_days: rejectedDays,
      p_published_days: publishedDays,
    }),
  purgeRaws: async (limit) => {
    const done = await rpc("purge_bottle_photo_raws", { p_limit: limit });
    return {
      enabled: done?.enabled === true,
      purged: Number(done?.purged) || 0,
      paths: (done?.paths ?? []).map(String),
    };
  },
};

console.log(`${values.apply ? "APPLY" : "DRY RUN"} · project ${ref} · bucket ${BUCKET}`);
let failed = false;
// retention first: what it leaves behind when a file cannot be removed, the sweep picks up
if (!values["skip-retention"]) {
  const purge = await purgeExpiredRaws(store, db, {
    apply: values.apply,
    ...(preview ? { preview } : {}),
  });
  console.log("retention:", JSON.stringify(purge, null, 2));
  if (!purge.enabled && purge.errors.length === 0)
    console.log("retention: no period is set in the database, so nothing is ever purged.");
  failed ||= purge.errors.length > 0;
}
if (!values["skip-sweep"]) {
  const sweep = await sweepOrphanPhotos(store, db, {
    apply: values.apply,
    ...(graceHours === undefined ? {} : { graceHours }),
  });
  console.log("files without a row:", JSON.stringify(sweep, null, 2));
  failed ||= sweep.errors.length > 0;
}
process.exit(failed ? 1 : 0);
