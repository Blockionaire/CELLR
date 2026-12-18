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
 * combination and must never become it: it switches on `purchase_intel`, `scan_resolver` and the Sommelier parts
 * `check` and `menu`, modules that stay off until their own approved activation, so their on-paths are exercised
 * here too. It satisfies the drift rules below (they hold for any profile 3103 and 3104 may test).
 */
export const SYNTHETIC_PROFILE: Profile = Object.freeze({
  CELLR_FEATURES:
    "wine_search,sources_panel,catalog_ratings,sommelier_interactive,purchase_intel,scan_resolver",
  CELLR_SOMMELIER: "quantities,annotate,check,menu",
});

const MAX_RAW = 2_000;
// What the parsers read at most; anything longer would be cut silently.
const MAX_VALUE: Partial<Record<ProfileKey, number>> = {
  CELLR_SOMMELIER: 200,
  CELLR_SCAN_BETA: 200,
};
const MAX_DEFAULT = 400; // parseFeatures
/** Each setting other than the two lists, by its explicit allowlist (exactly what the code reads as on or off). */
const ALLOWED_VALUES: Partial<Record<ProfileKey, readonly string[]>> = {
  CELLR_SMART_CELLAR: ["", "off", "read", "write"],
  CELLR_SMART_CELLAR_3D: ["", "0", "1"],
  CELLR_SMART_CELLAR_BUILDER: ["", "0", "1"],
  CELLR_SMART_CELLAR_PLACEMENT: ["", "0", "1"],
  CELLR_SMART_CELLAR_ADVICE: ["", "0", "1"],
  CELLR_BULK_SCAN: ["", "open", "premium"],
};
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
  // Neither the name nor the number of unknown keys is printed: a name could itself be something not to log.
  if (entries.some(([key]) => !allowed.has(key)))
    problems.push(`a key that is not a feature switch (allowed: ${PROFILE_KEYS.join(", ")})`);
  for (const [key, raw] of entries) {
    if (!allowed.has(key)) continue;
    if (typeof raw !== "string") {
      problems.push(`${key}: not a string`);
      continue;
    }
    const max = MAX_VALUE[key as ProfileKey] ?? MAX_DEFAULT;
    if (raw.length > max) problems.push(`${key}: longer than ${max} characters`);
    if (/[:/@\\]/.test(raw)) problems.push(`${key}: holds a URL, path or address`);
    const values = ALLOWED_VALUES[key as ProfileKey];
    if (values && !values.includes(raw.trim()))
      problems.push(`${key}: not one of ${values.filter(Boolean).join(", ")} (or empty)`);
  }
  if (problems.length > 0) return problems;
  const profile = value as Profile;

  if (profile.CELLR_FEATURES !== undefined) {
    const listed = names(profile.CELLR_FEATURES);
    const known = new Set<string>(FEATURES);
    if (listed.some((n) => n !== "all" && !known.has(n)))
      problems.push("CELLR_FEATURES: an unknown feature name");
    // Every switch is named: `all` would hide which modules are on, and could start a new one by accident.
    if (listed.includes("all"))
      problems.push("CELLR_FEATURES: `all` is not allowed; name each switch");
    const flags = parseFeatures(profile.CELLR_FEATURES);
    if (listed.some((n) => known.has(n) && !flags[n as keyof FeatureFlags]))
      problems.push(
        "CELLR_FEATURES: a switch named without the switch it needs (it would stay off)",
      );
  }
  if (profile.CELLR_SOMMELIER !== undefined) {
    if (parseSommelierParts(profile.CELLR_SOMMELIER).unknown.length > 0)
      problems.push("CELLR_SOMMELIER: an unknown part name");
  }
  // CELLR_SCAN_BETA is accepted as production has it, but does nothing on 3105: it needs CELLR_SCAN_BETA_USER_IDS
  // (user ids, refused here), so no test person is ever in the beta.
  const beta = names(profile.CELLR_SCAN_BETA);
  if (beta.some((n) => n !== "scan_resolver" && n !== "scan_record_text"))
    problems.push(
      "CELLR_SCAN_BETA: only scan_resolver and scan_record_text are scanner beta switches",
    );
  return problems;
}

/**
 * Configuration drift between the servers: 3103 and 3104 each test part of production, so neither may switch on a
 * feature or a Sommelier part the profile does not. One-way on purpose: the profile may hold more, so production's
 * future values never have to be written into the public servers.ts. (3103's Bulk Scan policy is a deliberate test
 * choice, see servers.ts.) The messages name no value and no number.
 */
export function driftProblems(profile: Profile): string[] {
  const problems: string[] = [];
  const mine = modulesOf(profile);
  const beyond = (raw: string) => {
    const theirs = parseFeatures(raw);
    return FEATURES.some((f) => theirs[f] && !mine.features[f]);
  };
  if (beyond(MILESTONE1_ENV.CELLR_FEATURES))
    problems.push(
      "drift: the milestone-1 server (3103) switches on a feature the profile does not",
    );
  if (beyond(INTERACTIVE_ENV.CELLR_FEATURES))
    problems.push(
      "drift: the interactive server (3104) switches on a feature the profile does not",
    );
  const parts = parseSommelierParts(INTERACTIVE_ENV.CELLR_SOMMELIER).on;
  if ([...parts].some((p) => !mine.parts.has(p)))
    problems.push(
      "drift: the interactive server (3104) switches on a Sommelier part the profile does not",
    );
  return problems;
}

export type ProfileResult =
  | { ok: true; source: "approved" | "synthetic"; profile: Profile }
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
    // One line: GitHub masks a secret line by line, and one line is masked as one string.
    if (/[\r\n]/.test(raw.trim())) return fail(false, "more than one line");
    try {
      value = JSON.parse(raw);
    } catch {
      return fail(false, "not valid JSON (one line, double quotes)");
    }
    // JSON.parse keeps the last of two equal keys without a word; a key written twice is refused instead.
    const written = [...raw.matchAll(/"((?:[^"\\]|\\.)*)"\s*:/g)].length;
    if (value && typeof value === "object" && written > Object.keys(value).length)
      return fail(false, "a key written twice");
  }
  const problems = profileProblems(value);
  if (problems.length === 0) problems.push(...driftProblems(value as Profile));
  if (problems.length > 0) return fail(false, problems.join("; "));
  const profile = Object.fromEntries(
    Object.entries(value as Profile).map(([k, v]) => [k, v!.trim()]),
  ) as Profile;
  return { ok: true, source, profile };
}
