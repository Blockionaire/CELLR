import {
  FEATURES,
  parseFeatures,
  parseSommelierParts,
  type FeatureFlags,
  type SommelierPart,
} from "@cellr/domain";
import { INTERACTIVE_ENV, MILESTONE1_ENV } from "./servers";

/**
 * THE PRODUCTION-EQUIVALENT FEATURE PROFILE (docs/sprints/sommelier-interactive-ux/PROD-EQUIVALENT-CI.md).
 *
 * The end-to-end suite runs a sixth server (3105) with exactly the feature switches production runs, so the
 * interactions between the features that are on are tested together, and every module that is off is proven off.
 * Those switches are not written in this public repository: they come from the GitHub Actions secret
 * `E2E_PRODUCTION_PROFILE` (a secret, not a variable, so no log shows it), a one-line JSON object of environment
 * variable names to strings, for instance (placeholder values):
 *
 *   {"CELLR_FEATURES":"feature_a,feature_b","CELLR_SOMMELIER":"part_a"}
 *
 * Only switches are accepted: never a credential, a URL, a database setting or a user id. Every check here reports
 * WHICH key or rule is wrong, never a value, so a failing run reveals nothing of the profile either.
 *
 * Everything 3105 talks to is the local stack and its fake model: synthetic data, no production service, no paid
 * model call. Nothing here, nor anything in CI, ever writes a deployment's configuration.
 */

export const PROFILE_ENV = "E2E_PRODUCTION_PROFILE";
/** `synthetic` selects SYNTHETIC_PROFILE instead (a manual CI run only; never on push or schedule). */
export const SOURCE_ENV = "E2E_PROFILE_SOURCE";
export const PROFILE_DOC = "docs/sprints/sommelier-interactive-ux/PROD-EQUIVALENT-CI.md";

/** The Smart Cellar gates the code reads (server/env.ts). Accepted, but see SMART_CELLAR_NOTE. */
export const SMART_CELLAR_GATES = [
  "CELLR_SMART_CELLAR",
  "CELLR_SMART_CELLAR_3D",
  "CELLR_SMART_CELLAR_BUILDER",
  "CELLR_SMART_CELLAR_PLACEMENT",
  "CELLR_SMART_CELLAR_ADVICE",
] as const;
/**
 * The Smart Cellar opens in production only on a Vercel production deployment whose database host equals
 * CELLR_SMART_CELLAR_PRODUCTION_DATABASE (lib/smart-cellar-release.ts); an unmarked local build stays closed
 * whatever these say. 3105 can therefore carry the gates but cannot mirror their effect: the preview server (3102)
 * and the 3D suite cover them. The database host itself is a deployment fact, not a switch, and is refused.
 */
export const SMART_CELLAR_NOTE = "Smart Cellar gates: carried on 3105, effect covered by 3102";

/** Every name a profile may hold: feature switches only. */
export const PROFILE_KEYS = [
  "CELLR_FEATURES",
  "CELLR_SOMMELIER",
  ...SMART_CELLAR_GATES,
  "CELLR_BULK_SCAN",
  "CELLR_SCAN_BETA",
] as const;
export type ProfileKey = (typeof PROFILE_KEYS)[number];
export type Profile = Partial<Record<ProfileKey, string>>;

/**
 * SYNTHETIC, for a manual CI run (`profile: synthetic`) and for running the spec locally. It is NOT production's
 * combination and must never become it: it switches on `purchase_intel`, a module that stays off until its own
 * approved activation. It does satisfy the drift rules below (they hold for any profile 3103 and 3104 may test).
 */
export const SYNTHETIC_PROFILE: Profile = Object.freeze({
  CELLR_FEATURES: "wine_search,sources_panel,catalog_ratings,sommelier_interactive,purchase_intel",
  CELLR_SOMMELIER: "quantities,annotate",
});

const MAX_RAW = 2_000;
const MAX_VALUE = 400; // parseFeatures reads at most 400 characters; anything longer would be cut silently
const names = (raw: string | undefined) =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

/** What the switches of a profile turn on, through the application's own parsers. */
export function modulesOf(profile: Profile): {
  features: FeatureFlags;
  parts: ReadonlySet<SommelierPart>;
} {
  return {
    features: parseFeatures(profile.CELLR_FEATURES),
    parts: parseSommelierParts(profile.CELLR_SOMMELIER).on,
  };
}

/** The rules a profile must meet, as messages that name a key and a rule, never a value. Empty: valid. */
export function profileProblems(value: unknown): string[] {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return ["the profile is not a JSON object"];
  const problems: string[] = [];
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) problems.push("the profile is empty");
  const allowed = new Set<string>(PROFILE_KEYS);
  const unknownKeys = entries.filter(([key]) => !allowed.has(key)).length;
  // The name of an unknown key is not printed either: it could itself be something that must not be logged.
  if (unknownKeys > 0)
    problems.push(
      `${unknownKeys} key(s) that are not feature switches (allowed: ${PROFILE_KEYS.join(", ")})`,
    );
  for (const [key, raw] of entries) {
    if (!allowed.has(key)) continue;
    if (typeof raw !== "string") {
      problems.push(`${key}: not a string`);
      continue;
    }
    if (raw.length > MAX_VALUE) problems.push(`${key}: longer than ${MAX_VALUE} characters`);
    if (/[:/@\\]/.test(raw)) problems.push(`${key}: holds a URL, path or address`);
  }
  if (problems.length > 0) return problems;
  const profile = value as Profile;

  if (profile.CELLR_FEATURES !== undefined) {
    const listed = names(profile.CELLR_FEATURES);
    const known = new Set<string>(FEATURES);
    const unknown = listed.filter((n) => n !== "all" && !known.has(n)).length;
    if (unknown > 0) problems.push(`CELLR_FEATURES: ${unknown} unknown feature name(s)`);
    // Every switch is named: `all` would hide which modules are on, and could start a new one by accident.
    if (listed.includes("all"))
      problems.push("CELLR_FEATURES: `all` is not allowed; name each switch");
    const flags = parseFeatures(profile.CELLR_FEATURES);
    const unmet = listed.filter((n) => known.has(n) && !flags[n as keyof FeatureFlags]).length;
    if (unmet > 0)
      problems.push(
        `CELLR_FEATURES: ${unmet} switch(es) named without the switch they need (they would stay off)`,
      );
  }
  if (profile.CELLR_SOMMELIER !== undefined) {
    const unknown = parseSommelierParts(profile.CELLR_SOMMELIER).unknown.length;
    if (unknown > 0) problems.push(`CELLR_SOMMELIER: ${unknown} unknown part name(s)`);
  }
  const smart = profile.CELLR_SMART_CELLAR;
  if (smart !== undefined && !["", "off", "read", "write"].includes(smart.trim().toLowerCase()))
    problems.push("CELLR_SMART_CELLAR: must be off, read or write");
  for (const gate of SMART_CELLAR_GATES.slice(1)) {
    const v = profile[gate];
    if (v !== undefined && !/^[a-z0-9]{0,8}$/i.test(v.trim()))
      problems.push(`${gate}: must be a short on/off value`);
  }
  const bulk = profile.CELLR_BULK_SCAN;
  if (bulk !== undefined && !["", "open", "premium"].includes(bulk.trim().toLowerCase()))
    problems.push("CELLR_BULK_SCAN: must be open or premium");
  const beta = names(profile.CELLR_SCAN_BETA);
  if (beta.some((n) => n !== "scan_resolver" && n !== "scan_record_text"))
    problems.push(
      "CELLR_SCAN_BETA: only scan_resolver and scan_record_text are scanner beta switches",
    );
  return problems;
}

/**
 * Configuration drift between the servers: 3103 and 3104 each test part of production, so neither may switch on a
 * feature the profile does not, and 3104's Sommelier parts are exactly the profile's. (3103's Bulk Scan policy is a
 * deliberate test choice, see servers.ts.) The servers' own switches are public; the messages still name no value.
 */
export function driftProblems(profile: Profile): string[] {
  const problems: string[] = [];
  const mine = modulesOf(profile);
  const notIn = (raw: string) => {
    const theirs = parseFeatures(raw);
    return FEATURES.filter((f) => theirs[f] && !mine.features[f]).length;
  };
  const m1 = notIn(MILESTONE1_ENV.CELLR_FEATURES);
  if (m1 > 0)
    problems.push(
      `drift: the milestone-1 server (3103) switches on ${m1} feature(s) the profile does not`,
    );
  const ia = notIn(INTERACTIVE_ENV.CELLR_FEATURES);
  if (ia > 0)
    problems.push(
      `drift: the interactive server (3104) switches on ${ia} feature(s) the profile does not`,
    );
  const parts = parseSommelierParts(INTERACTIVE_ENV.CELLR_SOMMELIER).on;
  const same = parts.size === mine.parts.size && [...parts].every((p) => mine.parts.has(p));
  if (!same)
    problems.push(
      "drift: the interactive server's (3104) Sommelier parts differ from the profile's",
    );
  return problems;
}

export type ProfileResult =
  | { ok: true; source: "approved" | "synthetic"; profile: Profile; keys: number }
  | { ok: false; missing: boolean; reason: string };

/** The profile this run uses, validated and checked for drift. Reads only the two variables above. */
export function resolveProfile(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ProfileResult {
  const fail = (missing: boolean, why: string): ProfileResult => ({
    ok: false,
    missing,
    reason: `${PROFILE_ENV} is ${missing ? "missing" : "invalid"}: ${why}; see ${PROFILE_DOC}`,
  });
  const source = (env[SOURCE_ENV] ?? "").trim() || "approved";
  if (source !== "approved" && source !== "synthetic")
    return fail(false, `${SOURCE_ENV} must be "approved" or "synthetic"`);
  let value: unknown;
  if (source === "synthetic") value = SYNTHETIC_PROFILE;
  else {
    const raw = env[PROFILE_ENV];
    if (raw === undefined || raw.trim() === "")
      return fail(true, "no approved profile is configured for this run");
    if (raw.length > MAX_RAW) return fail(false, `longer than ${MAX_RAW} characters`);
    try {
      value = JSON.parse(raw);
    } catch {
      return fail(false, "not valid JSON (one line, double quotes)");
    }
  }
  const problems = profileProblems(value);
  if (problems.length === 0) problems.push(...driftProblems(value as Profile));
  if (problems.length > 0) return fail(false, problems.join("; "));
  const profile = Object.fromEntries(
    Object.entries(value as Profile).map(([k, v]) => [k, v!.trim()]),
  ) as Profile;
  return { ok: true, source, profile, keys: Object.keys(profile).length };
}
