// Preview isolation, checked on the real build (docs/review-environment/PREVIEW-ISOLATION.md). The unit tests prove
// the rule (src/lib/database-isolation.test.ts); this proves the BUILD obeys it. `next build` is started the way
// Vercel starts it and `next dev` the way a developer starts it, each with a database it may not have: production's
// address as a preview, as a custom environment, without markers and with the markers a file pulled from Vercel's
// Production environment carries; `next dev` with and without those markers; production's address behind invisible
// characters (which the environment schema trims away); an address no list approves on a preview; and production's
// address with credentials in it. Each must stop while loading next.config.ts, with the
// isolation message and the expected reason, before anything is compiled or served. One that gets past that point
// fails this check and is stopped.
//
// It needs no secret and reaches nothing: the address is the public identifier already listed in code, the other
// address is reserved and never resolves, the key is a placeholder, and the build never gets far enough to use any.
//   node apps/web/scripts/preview-isolation-check.mjs
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { PRODUCTION_DATABASE_HOSTS } from "../src/lib/smart-cellar-write-target.ts";

const WEB = path.resolve(import.meta.dirname, "..");
// Next itself, started with this Node: no package manager and no shell in between, on every platform
const NEXT = path.join(
  path.dirname(createRequire(path.join(WEB, "package.json")).resolve("next/package.json")),
  "dist",
  "bin",
  "next",
);
const LIMIT_MS = 90_000;
// Set to "" rather than deleted: Next does not let a `.env*` file fill a variable that is set, even when it is empty,
// so a developer's own `.env.local` cannot change what a case means. Blank names nothing (lib/database-isolation.ts).
const MARKERS = ["VERCEL", "VERCEL_ENV", "VERCEL_TARGET_ENV", "VERCEL_URL", "VERCEL_DEPLOYMENT_ID"];
// What `vercel env pull --environment=production` writes: the markers, but no deployment's identity
const PULLED_FROM_PRODUCTION = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
};
// `next dev` announces itself before it reads its configuration, and never ends by itself when the check is gone:
// 30 s is ample for the refusal (it takes about a second). The port is never served when the check works.
const DEV = { command: ["dev", "--port", "3497"], limit: 30_000 };

const production = (host) => `https://${host}`;
const CASES = [
  { name: "a preview", env: { VERCEL: "1", VERCEL_ENV: "preview" }, reason: "preview" },
  {
    name: "a custom environment",
    env: { VERCEL: "1", VERCEL_ENV: "production", VERCEL_TARGET_ENV: "staging" },
    reason: "preview",
  },
  { name: "a build without markers", env: {}, reason: "unmarked" },
  {
    name: "a build with a file pulled from Production (markers, no deployment)",
    env: PULLED_FROM_PRODUCTION,
    reason: "unmarked",
  },
  { name: "next dev", ...DEV, env: {}, reason: "development" },
  {
    name: "next dev with a file pulled from Production, and a deployment's identity besides",
    ...DEV,
    env: {
      ...PULLED_FROM_PRODUCTION,
      VERCEL_URL: "isolation-check.invalid",
      VERCEL_DEPLOYMENT_ID: "dpl_isolation_check",
    },
    reason: "development",
  },
  // the environment schema trims these away before the clients connect: the judgement must not be blind to them
  {
    name: "a preview with production's address behind a no-break space",
    env: { VERCEL: "1", VERCEL_ENV: "preview" },
    url: (host) => `\u00A0https://${host}`,
    reason: "preview",
  },
  {
    name: "next dev with production's address between a zero-width space and a byte order mark",
    ...DEV,
    env: {},
    url: (host) => `\u200Bhttps://${host}\uFEFF`,
    reason: "development",
  },
  {
    name: "a preview with credentials in production's address",
    env: { VERCEL: "1", VERCEL_ENV: "preview" },
    url: (host) => `https://isolation-check@${host}`,
    reason: "unreadable",
  },
  // `.invalid` is reserved (RFC 2606): it names no one and never resolves. Production under another name looks the same.
  {
    name: "a preview with an address no list approves",
    env: { VERCEL: "1", VERCEL_ENV: "preview" },
    url: () => "https://isolation-check.invalid",
    once: true,
    reason: "unapproved",
  },
];

/** Every spelling of a production host in `text` replaced, so nothing printed here names one. */
function redact(text) {
  let out = text;
  for (const host of PRODUCTION_DATABASE_HOSTS)
    out = out.replace(
      new RegExp(host.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
      "<production host>",
    );
  return out;
}

function stopTree(child) {
  if (child.pid === undefined) return;
  if (process.platform === "win32") {
    // `next dev` starts workers of its own: end the whole tree
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function start({ command = ["build"], env: extra, limit = LIMIT_MS }, url) {
  const env = { ...process.env };
  for (const name of MARKERS) env[name] = "";
  // `next build` and `next dev` each set their own NODE_ENV when none is given
  delete env.NODE_ENV;
  Object.assign(env, extra, {
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_isolation_check_0000",
  });
  return new Promise((resolve) => {
    let output = "";
    let timedOut = false;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ output, timedOut, ...result });
    };
    const child = spawn(process.execPath, [NEXT, ...command], {
      cwd: WEB,
      env,
      detached: process.platform !== "win32",
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      timedOut = true;
      stopTree(child);
    }, limit);
    const collect = (chunk) => (output += chunk);
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    // a process that cannot be started is a failure of this check, never a crash of it
    child.on("error", (error) => finish({ code: null, startError: error.message }));
    child.on("close", (code) => finish({ code }));
  });
}

const failures = [];
const runs = CASES.flatMap((one) =>
  one.once
    ? [{ one, url: one.url() }]
    : PRODUCTION_DATABASE_HOSTS.map((host) => ({ one, url: (one.url ?? production)(host) })),
);
for (const { one, url } of runs) {
  const { name, reason } = one;
  const { code, output, timedOut, startError } = await start(one, url);
  const refused =
    !startError &&
    !timedOut &&
    code !== 0 &&
    output.includes("PreviewIsolationError") &&
    output.includes(`reason: '${reason}'`) &&
    output.includes("Failed to load next.config.ts");
  // the address is public, but the rule for messages is: name no value
  const lower = output.toLowerCase();
  const silent = PRODUCTION_DATABASE_HOSTS.every((host) => !lower.includes(host.toLowerCase()));
  if (refused && silent) {
    console.log(`ok: ${name} is refused (${reason})`);
    continue;
  }
  const why = startError
    ? `next could not be started (${startError})`
    : timedOut
      ? "it was still running after the time the refusal takes (it got past the check)"
      : !refused
        ? `expected a refusal while loading next.config.ts (${reason}), got exit code ${code}`
        : "the refusal printed the database address";
  const tail = redact(output).trimEnd().split(/\r?\n/).slice(-25).join("\n    ");
  failures.push(redact(`${name}: ${why}`) + (tail ? `\n    ${tail}` : ""));
}

if (failures.length > 0) {
  console.error("Preview isolation is broken:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
console.log(
  "Preview isolation holds: outside a Vercel production build, only the local stack or an approved staging " +
    "project; never production's database on a development server.",
);
