// Preview isolation, checked on the real build (docs/review-environment/PREVIEW-ISOLATION.md). The unit tests prove
// the rule (src/lib/database-isolation.test.ts); this proves the BUILD obeys it: `next build` is started the way
// Vercel starts it, configured with the production database's address, once as a preview, once as a custom
// environment and once with no markers at all. Each must stop while loading next.config.ts, with the isolation
// message, before anything is compiled. A build that gets past that point fails this check and is stopped.
//
// It needs no secret and reaches nothing: the address is the public identifier already listed in code, the key is
// a placeholder, and the build never gets far enough to use either.
//   node apps/web/scripts/preview-isolation-check.mjs
import { spawn } from "node:child_process";
import path from "node:path";
import { PRODUCTION_DATABASE_HOSTS } from "../src/lib/smart-cellar-write-target.ts";

const WEB = path.resolve(import.meta.dirname, "..");
const LIMIT_MS = 90_000;
const MARKERS = ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV"];

const CASES = [
  { name: "a preview", env: { VERCEL: "1", VERCEL_ENV: "preview" }, reason: "preview" },
  {
    name: "a custom environment",
    env: { VERCEL: "1", VERCEL_ENV: "production", VERCEL_TARGET_ENV: "staging" },
    reason: "preview",
  },
  { name: "a build without markers", env: {}, reason: "unmarked" },
];

function build(extra, host) {
  const env = { ...process.env };
  for (const name of MARKERS) delete env[name];
  Object.assign(env, extra, {
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: `https://${host}`,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_isolation_check_0000",
  });
  return new Promise((resolve) => {
    const child = spawn("pnpm", ["exec", "next", "build"], { cwd: WEB, env, detached: true });
    let output = "";
    let timedOut = false;
    const collect = (chunk) => (output += chunk);
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, LIMIT_MS);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, output, timedOut });
    });
  });
}

const failures = [];
for (const host of PRODUCTION_DATABASE_HOSTS) {
  for (const { name, env, reason } of CASES) {
    const { code, output, timedOut } = await build(env, host);
    const refused =
      !timedOut &&
      code !== 0 &&
      output.includes("PreviewIsolationError") &&
      output.includes(`reason: '${reason}'`) &&
      output.includes("Failed to load next.config.ts");
    // the address is public, but the rule for messages is: name no value
    const silent = !output.includes(host);
    if (refused && silent)
      console.log(`ok: ${name} is refused the production database (${reason})`);
    else
      failures.push(
        `${name}: ${
          timedOut
            ? "the build was still running after 90 s (it got past the check)"
            : !refused
              ? `expected a refusal while loading next.config.ts (${reason}), got exit code ${code}`
              : "the refusal printed the database address"
        }`,
      );
  }
}

if (failures.length > 0) {
  console.error("Preview isolation is broken:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
console.log(
  "Preview isolation holds: only a Vercel production build may have the production database.",
);
