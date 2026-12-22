/**
 * The switches of the two end-to-end servers that each mirror part of a production go-live (playwright.config.ts).
 * They live here, not inline in the config, so the production-equivalent profile's drift check
 * (production-profile.ts, `driftProblems`) compares the profile with exactly what these servers run.
 *
 * Synthetic test configuration only: nothing here is read from, or written to, a deployment.
 */

/**
 * Server 3103: milestone 1's switches (docs/sprints/ratings/ACTIVATION.md, step C4). `CELLR_BULK_SCAN=premium` is a
 * deliberate test choice (e2e/scanner2.spec.ts shows the Premium gate end to end) and is not part of the drift check.
 */
export const MILESTONE1_ENV = {
  CELLR_FEATURES: "catalog_ratings,sources_panel,wine_search",
  CELLR_BULK_SCAN: "premium",
} as const satisfies Record<string, string>;

/** Server 3104: the Sommelier's interactive answers over the V1+ parts (e2e/sommelier-interactive*.spec.ts). */
export const INTERACTIVE_ENV = {
  CELLR_FEATURES: "sommelier_interactive",
  CELLR_SOMMELIER: "annotate,quantities",
} as const satisfies Record<string, string>;

/**
 * Server 3106: the Sommelier's history (switch `sommelier_conversations`, migration 0081) over what 3104 runs
 * (e2e/sommelier-history*.spec.ts). Production does not have this switch, so this server is NOT part of the drift
 * check: the approved profile is not held to it, and it is not changed for it.
 */
export const CONVERSATIONS_ENV = {
  CELLR_FEATURES: "sommelier_interactive,sommelier_conversations",
  CELLR_SOMMELIER: "annotate,quantities",
} as const satisfies Record<string, string>;
