import { PRODUCTION_HOST_SHA256, parseConfig, type ProductionHosts, type RawEnv } from "./env.ts";

/**
 * What stops an EAS build before it costs one of the month's builds: a value that is missing, still a placeholder, or
 * of the wrong environment. The rules for the app's own values are env.ts's (parseConfig), so a build that passes here
 * is one the app accepts when it opens. Messages name variables, never values.
 *
 * Read by Node alone: by app.config.ts (Expo's config loader) and by scripts/build-check.mjs. The app never imports
 * it. Node reads TypeScript by leaving the types out, hence the `.ts` in the import.
 */
export const VARIANTS = {
  development: { suffix: ".dev", environment: "staging" },
  preview: { suffix: ".preview", environment: "staging" },
  production: { suffix: "", environment: "production" },
} as const;
export type Variant = keyof typeof VARIANTS;

type Env = Readonly<Record<string, string | undefined>>;

export interface Identity {
  name: string;
  /** Production's bundle identifier; the other variants add their suffix. */
  bundleId: string;
}

/**
 * Where the configuration is read:
 * - "none": Expo Go, the checks, `eas init`, `eas env:…`. No build, so nothing is required.
 * - "computer": `eas build`, before anything is uploaded. EAS reads the configuration twice there, first with the
 *   profile of eas.json alone and then with the variables of the EAS environment (eas-cli,
 *   evaluateConfigWithEnvVarsAsync). So as long as none of those variables is there, their absence says nothing yet.
 * - "complete": on EAS's own machine, or in `pnpm build:check`. Everything has to be there.
 */
export type Stage = "none" | "computer" | "complete";

export function stageOf(env: Env): Stage {
  if (env.EAS_BUILD === "true") return "complete";
  return env.CELLR_APP_VARIANT?.trim() ? "computer" : "none";
}

/** The variant a build says it is; unset is production, which is also what is shown when nothing is built. */
export function variantOf(env: Env): Variant {
  const value = env.CELLR_APP_VARIANT?.trim() || "production";
  if (!Object.hasOwn(VARIANTS, value))
    throw new Error(`CELLR_APP_VARIANT must be one of: ${Object.keys(VARIANTS).join(", ")}.`);
  return value as Variant;
}

/** The Expo project: the owner's shell names it; on EAS's own machine EAS does. */
export const projectIdOf = (env: Env): string | undefined =>
  env.CELLR_EAS_PROJECT_ID?.trim() || env.EAS_BUILD_PROJECT_ID?.trim() || undefined;

/** Set in the EAS environment of the profile's own name, never in the repository. */
const FROM_EAS = [
  "EXPO_PUBLIC_API_BASE_URL",
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
] as const;

/** What a value looks like when somebody still has to fill it in. */
const PLACEHOLDER =
  /your([-_. ]|company|name|app|team|domain)|example|placeholder|change-?me|\.\.\.|[<>…]/i;
/** Names that lead nowhere on the internet (RFC 2606, RFC 6761), and a bare name or an address. */
const NOWHERE = /^[^.]+$|\.(test|invalid|localhost|local|internal)$|^[\d.]+$|^\[/i;

const BUNDLE_ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*){1,}$/i;
/** The owner's own name for things is not to be in it (owner's decision of 2026-12-24): it can never change. */
const NOT_IN_BUNDLE_ID = /blockionaire/i;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function identityProblems({ name, bundleId }: Identity): string[] {
  const problems: string[] = [];
  const file = "src/config/app-name.json";
  if (!name.trim() || name !== name.trim() || PLACEHOLDER.test(name))
    problems.push(`${file}: "name" is empty or a placeholder.`);
  // App Store Connect takes a name of 2 to 30 characters.
  else if (name.length < 2 || name.length > 30)
    problems.push(`${file}: "name" must have 2 to 30 characters.`);
  if (!bundleId.trim() || PLACEHOLDER.test(bundleId))
    problems.push(
      `${file}: "bundleId" is still a placeholder. The owner decides it once: it can never change after the first upload.`,
    );
  else if (!BUNDLE_ID.test(bundleId))
    problems.push(`${file}: "bundleId" is not a bundle identifier (letters, digits, - and dots).`);
  else if (NOT_IN_BUNDLE_ID.test(bundleId))
    problems.push(`${file}: "bundleId" holds a name the owner does not want in it.`);
  return problems;
}

export interface BuildInput {
  env: Env;
  identity: Identity;
  stage: Stage;
  /** Production's host hashes. Tests pass made-up ones. */
  production?: ProductionHosts;
}

/** Every reason not to build, or none. */
export function buildProblems({ env, identity, stage, production }: BuildInput): string[] {
  if (stage === "none") return [];
  const problems = identityProblems(identity);

  const said = env.CELLR_APP_VARIANT?.trim();
  if (!said) return [...problems, "CELLR_APP_VARIANT is not set (eas.json sets it per profile)."];
  if (!Object.hasOwn(VARIANTS, said))
    return [...problems, `CELLR_APP_VARIANT must be one of: ${Object.keys(VARIANTS).join(", ")}.`];
  const variant = said as Variant;
  const profile = env.EAS_BUILD_PROFILE?.trim();
  if (profile && profile !== variant)
    problems.push("CELLR_APP_VARIANT is not the build profile that runs (EAS_BUILD_PROFILE).");

  const { environment } = VARIANTS[variant];
  if (env.EXPO_PUBLIC_CELLR_ENV?.trim() !== environment)
    problems.push(`EXPO_PUBLIC_CELLR_ENV must be ${environment} in a ${variant} build.`);
  if (!["on", "off"].includes(env.EXPO_PUBLIC_CELLR_FRIENDS ?? ""))
    problems.push("EXPO_PUBLIC_CELLR_FRIENDS must be written out as on or off in a build.");

  const projectId = projectIdOf(env);
  if (!projectId) problems.push("CELLR_EAS_PROJECT_ID is not set (the id that `eas init` shows).");
  else if (!UUID.test(projectId)) problems.push("CELLR_EAS_PROJECT_ID is not a project id.");

  if (stage === "complete" || FROM_EAS.some((name) => env[name]?.trim())) {
    const raw: RawEnv = {
      // Held to the profile's environment, whatever the variable says: a wrong one was named above, and must not
      // have the hosts judged by the wrong rule.
      EXPO_PUBLIC_CELLR_ENV: environment,
      EXPO_PUBLIC_API_BASE_URL: env.EXPO_PUBLIC_API_BASE_URL,
      EXPO_PUBLIC_SUPABASE_URL: env.EXPO_PUBLIC_SUPABASE_URL,
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    };
    const parsed = parseConfig(raw, { production: production ?? PRODUCTION_HOST_SHA256 });
    if (!parsed.ok) problems.push(...parsed.problems);
    for (const name of FROM_EAS) {
      const value = env[name]?.trim();
      if (value && (PLACEHOLDER.test(value) || leadsNowhere(value)))
        problems.push(`${name} is still a placeholder, or an address only one computer knows.`);
    }
  }
  return problems;
}

/** Only for the two addresses: the key is no URL, and passes. */
function leadsNowhere(value: string): boolean {
  if (!URL.canParse(value)) return false; // a broken address is parseConfig's to name
  return NOWHERE.test(new URL(value).hostname);
}

/** Throws with all of them at once: the person who fixes a build wants the whole list. */
export function assertBuild(input: BuildInput): void {
  const problems = buildProblems(input);
  if (problems.length > 0)
    throw new Error(
      `This build is not ready (docs/mobile/FIRST-BUILD.md):\n${problems.map((p) => `- ${p}`).join("\n")}`,
    );
}
