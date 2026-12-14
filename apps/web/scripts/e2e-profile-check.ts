// The production-equivalent profile, checked before the end-to-end suite starts (CI's e2e job; PROD-EQUIVALENT-CI.md).
// Validates E2E_PRODUCTION_PROFILE (or the synthetic profile, E2E_PROFILE_SOURCE=synthetic) with the application's own
// parsers and checks it for drift against the servers 3103 and 3104. Prints no value of the profile, ever: on success
// only how many keys it holds, on failure which key or rule is wrong.
//   pnpm --filter @cellr/web exec tsx scripts/e2e-profile-check.ts
import { resolveProfile } from "../e2e/profiles/production-profile";

const result = resolveProfile();
if (result.ok) {
  console.log(
    `profile valid (${result.keys} keys)${result.source === "synthetic" ? ", synthetic" : ""}`,
  );
} else {
  console.error(result.reason);
  process.exit(1);
}
