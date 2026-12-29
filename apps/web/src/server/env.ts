import "server-only";
import { adviceOpenIn } from "@/lib/smart-cellar-advice-gate";
import {
  parseAdminAllowlist,
  parseFeatures,
  parseRatingWeights,
  parseScanBeta,
  parseSommelierParts,
  type FeatureFlags,
  type RatingWeights,
  type ScanBeta,
  type SommelierParts,
} from "@cellr/domain";
import { builderAccessIn, type BuilderAccess } from "@/lib/smart-cellar-builder-gate";
import { placementAccessIn, type PlacementAccess } from "@/lib/smart-cellar-placement-gate";
import { cellarGalleryOpenIn } from "@/lib/cellar-gallery-gate";
import { smartCellarAccessIn, type SmartCellarAccess } from "@/lib/smart-cellar-gate";
import { smartCellarRendererOpenIn } from "@/lib/smart-cellar-renderer-gate";
import { scanGateIn, type ScanGate } from "@/lib/scan-bulk-gate";
import { demoOriginsIn } from "@/lib/demo-origins";
import { getPublicEnv, type PublicEnv } from "@/lib/public-env";
import { environmentLabelIn } from "@/lib/database-isolation";
import { publicSiteIn, type PublicSite } from "@/lib/public-site";
import { signupTextsIn, type SignupTexts } from "@/lib/signup-texts";
import { turnstileSiteKeyIn } from "@/lib/turnstile-site-key";
import { APPROVED_STAGING_DATABASE_HOSTS } from "@/lib/staging-databases";
import { logWarn } from "./log";

/** Server-side view of the environment. Validated lazily, so `next build` works without secrets. */
export type ServerEnv = PublicEnv;

export function getServerEnv(): ServerEnv {
  return getPublicEnv();
}

/**
 * The label every page shows on a deployment that is not the real CELLR: "staging" on an approved staging project
 * (lib/staging-databases.ts), and only there; nothing on production, on the local stack or on a database this
 * app cannot name (lib/database-isolation.ts).
 */
export function getEnvironmentLabel(): "staging" | null {
  return environmentLabelIn(process.env, APPROVED_STAGING_DATABASE_HOSTS);
}

/**
 * Running on Vercel: `VERCEL` is "1", set by the platform at build and at run time. Only there does the PIN's
 * per-source budget trust a header for the caller's address (server/auth/client-source.ts).
 */
export function isOnVercel(): boolean {
  return process.env.VERCEL === "1";
}

/** The exact origins the local demonstration's server also accepts for changes (see lib/demo-origins.ts). */
export function getTrustedDemoOrigins(): ReadonlySet<string> {
  return demoOriginsIn(process.env);
}

/**
 * The design-system page (/design) follows the same fail-closed rule as the galleries below
 * (lib/cellar-gallery-gate.ts): local development, or a Vercel preview deployment that asked for it with
 * DESIGN_GALLERY=1; never a production deployment, whatever is set there. Until Redesign 2.0 phase 2a the flag alone
 * opened it anywhere, production included.
 */
export function isDesignGalleryEnabled(): boolean {
  return cellarGalleryOpenIn(process.env);
}

/**
 * The Smart Cellar template gallery (/design/cellar-3d): local development, a Vercel preview deployment that asked
 * for it, never a production deployment whatever is set. The rule and its reasons: lib/cellar-gallery-gate.ts.
 */
export function isCellarGalleryEnabled(): boolean {
  return cellarGalleryOpenIn(process.env);
}

/**
 * The Redesign 2.0 screen prototypes (/design/prototypes) are unreleased designs, like the Smart Cellar template
 * gallery, and follow the same fail-closed rule (lib/cellar-gallery-gate.ts): local development, or a Vercel preview
 * deployment that asked for it with DESIGN_GALLERY=1; never a production deployment, whatever is set there.
 */
export function isPrototypeGalleryEnabled(): boolean {
  return cellarGalleryOpenIn(process.env);
}

/**
 * Whether the Smart Cellar API reads and writes here (CELLR_SMART_CELLAR: off | read | write). Writes open on
 * production only as the authorized release (lib/smart-cellar-release.ts:
 * CELLR_SMART_CELLAR_PRODUCTION_DATABASE, the exact production database host, on a Vercel production deployment). The rule: lib/smart-cellar-gate.ts.
 *
 * Every Smart Cellar gate below is handed the approved staging projects' hosts, so the fixed staging deployment
 * (lib/staging-deployment.ts: a Vercel production deployment on an approved staging project, `cellr-staging`) is
 * judged as a preview. This file is the only one that may read that list (lib/staging-databases.ts).
 */
export function getSmartCellarAccess(): SmartCellarAccess {
  return smartCellarAccessIn(process.env, APPROVED_STAGING_DATABASE_HOSTS);
}

/**
 * Whether the cellar's 3D view may use the new storage renderer for places with a template (CELLR_SMART_CELLAR_3D=1,
 * in `next dev`, on Vercel previews and in the authorized production release; never where the deployment cannot
 * be told). The
 * rule and its reasons: lib/smart-cellar-renderer-gate.ts.
 */
export function isSmartCellarRendererEnabled(): boolean {
  return smartCellarRendererOpenIn(
    process.env,
    getSmartCellarAccess(),
    APPROVED_STAGING_DATABASE_HOSTS,
  );
}

/**
 * Whether the Rack Builder may be shown here (CELLR_SMART_CELLAR_BUILDER=1: `next dev`, Vercel previews or the
 * production release), and whether it may save (the API's write level). The
 * rule and its reasons: lib/smart-cellar-builder-gate.ts.
 */
export function getBuilderAccess(): BuilderAccess {
  return builderAccessIn(process.env, getSmartCellarAccess(), APPROVED_STAGING_DATABASE_HOSTS);
}

/**
 * Whether bottles may be placed, moved and swapped through the new cellar view (CELLR_SMART_CELLAR_PLACEMENT=1: dev,
 * previews or the production release), whether that may write (the API's write level) and whether depth may
 * be written (never in this version). The rule and its reasons: lib/smart-cellar-placement-gate.ts.
 */
export function getPlacementAccess(): PlacementAccess {
  return placementAccessIn(process.env, getSmartCellarAccess(), APPROVED_STAGING_DATABASE_HOSTS);
}

/**
 * Whether placement advice may be given: CELLR_SMART_CELLAR_ADVICE (lib/smart-cellar-advice-gate.ts, sprint 5).
 * Read-only, never more than the placement gate.
 */
export function isAdviceOpen(): boolean {
  return adviceOpenIn(process.env, getPlacementAccess(), APPROVED_STAGING_DATABASE_HOSTS);
}

export interface AiEnv {
  /** Null = no AI key: every AI feature falls back to its plain version. */
  apiKey: string | null;
  /** Any OpenAI-compatible endpoint. */
  baseUrl: string;
  /** Reads pictures (label scanning). */
  visionModel: string;
  /** Talks: web-search valuations, and anything without its own model. */
  chatModel: string;
  /** Sommelier and wine profiles (AI_MODEL_ADVICE); the chat model when unset. */
  adviceModel: string;
  /** For models with a documented reasoning effort only (AI_REASONING_EFFORT): none (default), low or medium. */
  reasoningEffort: ReasoningEffort;
}

export type ReasoningEffort = "none" | "low" | "medium";
const EFFORTS: readonly ReasoningEffort[] = ["none", "low", "medium"];

/** Which AI is configured. Model ids are configuration, so a better one is a settings change, not a release. */
export function getAiEnv(): AiEnv {
  const clean = (v: string | undefined) => (v && v.trim() !== "" ? v.trim() : null);
  const chatModel = clean(process.env.AI_MODEL_CHAT) ?? "gpt-6-luna";
  return {
    apiKey: clean(process.env.OPENAI_API_KEY),
    baseUrl: (clean(process.env.AI_BASE_URL) ?? "https://api.openai.com/v1").replace(/\/+$/, ""),
    visionModel: clean(process.env.AI_MODEL_VISION) ?? "gpt-6-luna",
    chatModel,
    adviceModel: clean(process.env.AI_MODEL_ADVICE) ?? chatModel,
    reasoningEffort: EFFORTS.find((e) => e === clean(process.env.AI_REASONING_EFFORT)) ?? "none",
  };
}

/**
 * The platform-wide AI budget, in micro-USD (from AI_BUDGET_DAILY_USD / AI_BUDGET_MONTHLY_USD, plain dollar
 * amounts like "5" or "2.50"), and what one person may use of it per UTC day and UTC month (AI_BUDGET_PERSON_DAILY_USD,
 * AI_BUDGET_PERSON_MONTHLY_USD), after an amount to start with, once per person (AI_BUDGET_PERSON_START_USD). Unset, empty
 * or nonsense = no limit of that kind (no start), never a lockout. Server only.
 */
export interface AiBudgetEnv {
  personDailyUsdMicro: number | null;
  personMonthlyUsdMicro: number | null;
  personStartUsdMicro: number | null;
  dailyUsdMicro: number | null;
  monthlyUsdMicro: number | null;
}

/** A plain dollar amount ("5", "2.50") in micro-USD; null for anything else. */
function usdMicro(v: string | undefined): number | null {
  if (!v || v.trim() === "") return null;
  const n = Number(v.trim());
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1_000_000) : null;
}

export function getAiBudgetEnv(): AiBudgetEnv {
  return {
    personDailyUsdMicro: usdMicro(process.env.AI_BUDGET_PERSON_DAILY_USD),
    personMonthlyUsdMicro: usdMicro(process.env.AI_BUDGET_PERSON_MONTHLY_USD),
    personStartUsdMicro: usdMicro(process.env.AI_BUDGET_PERSON_START_USD),
    dailyUsdMicro: usdMicro(process.env.AI_BUDGET_DAILY_USD),
    monthlyUsdMicro: usdMicro(process.env.AI_BUDGET_MONTHLY_USD),
  };
}

/**
 * What one household, and one person, may spend on price look-ups in a calendar month (UTC), in micro-USD: from
 * AI_PRICES_HOUSEHOLD_MONTHLY_USD, a plain dollar amount. Unset, empty, zero or nonsense: null, and then looking up the
 * prices of many wines at once is not offered (server/privileged/price-month.ts). Server only; never shown.
 */
export function getPriceMonthUsdMicro(): number | null {
  return usdMicro(process.env.AI_PRICES_HOUSEHOLD_MONTHLY_USD);
}

/** The keys that let this app send Web Push messages (VAPID). Null = reminders on the phone are not switched on. */
export interface PushEnv {
  publicKey: string;
  privateKey: string;
  /** Who sends: "mailto:you@example.com" or the app's https address. */
  subject: string;
}

export function getPushEnv(): PushEnv | null {
  const clean = (v: string | undefined) => v?.trim() || null;
  const publicKey = clean(process.env.VAPID_PUBLIC_KEY);
  const privateKey = clean(process.env.VAPID_PRIVATE_KEY);
  const subject = clean(process.env.VAPID_SUBJECT);
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

/**
 * The robot check before a code is e-mailed (docs/OPEN-SIGNUP.md): Cloudflare Turnstile's site key
 * (CELLR_TURNSTILE_SITE_KEY), or null when there is no check. Null: nothing of Cloudflare is loaded or named anywhere, and a code is asked for without it.
 */
export function getTurnstileSiteKey(): string | null {
  return turnstileSiteKeyIn(process.env);
}

/** What a scheduled job must show to run (Vercel sends it as "Authorization: Bearer …"). Null = no scheduled jobs. */
export function getCronSecret(): string | null {
  return process.env.CRON_SECRET?.trim() || null;
}

/**
 * Who may open the internal admin dashboard: Supabase Auth user ids from CELLR_ADMIN_USER_IDS (server only, never
 * sent to the browser). Unset, empty or malformed admits nobody.
 */
export function getAdminAllowlist(): ReadonlySet<string> {
  return parseAdminAllowlist(process.env.CELLR_ADMIN_USER_IDS);
}

/**
 * Which Wine Intelligence features are switched on in this deployment: names from CELLR_FEATURES, comma-separated
 * (or "all"). Unset = everything off, so every flow works as it did before. Server only: pages pass the booleans on.
 */
export function getFeatures(): FeatureFlags {
  return parseFeatures(process.env.CELLR_FEATURES);
}

/**
 * The scanner beta (C5-OWNER-CHECKLIST.md §7): the new scanner for the people in CELLR_SCAN_BETA_USER_IDS, with the
 * switches in CELLR_SCAN_BETA. Unset, empty or malformed: nobody (fails closed). Server only.
 */
export function getScanBeta(): ScanBeta {
  return parseScanBeta(process.env.CELLR_SCAN_BETA_USER_IDS, process.env.CELLR_SCAN_BETA);
}

/**
 * The CELLR score's weights (docs/sprints/ratings/DESIGN.md §4): CELLR_COMMUNITY_WEIGHT, the weight of one CELLR
 * review (an integer 1–20, default 5), and CELLR_EXTERNAL_WEIGHT_CAP, the most external ratings that count (an integer
 * 10–500, default 50). Unset or invalid: the default. The weights used are sent with the ratings and shown on the
 * methodology page, so the score is never weighed differently from what it says.
 */
export function getRatingWeights(): RatingWeights {
  return parseRatingWeights({
    cellr: process.env.CELLR_COMMUNITY_WEIGHT,
    externalCap: process.env.CELLR_EXTERNAL_WEIGHT_CAP,
  });
}

/**
 * The automatic wine profile after a wine is added (A5, docs/AUTO-PROFILE.md): on only when CELLR_AUTO_PROFILE is
 * exactly `on`, without spaces around it. Unset, empty or anything else (" on ", "ON", "true"): off, and a profile is written only when the person asks for it, as
 * before. Not part of CELLR_FEATURES, so `all` there never turns it on. Server only.
 */
export function getAutoProfile(): boolean {
  return process.env.CELLR_AUTO_PROFILE === "on";
}

let saidAutoProfileCannotRun = false;

/**
 * Whether the automatic profile can really run here: the switch is exactly `on` (`getAutoProfile`) AND the AI has a
 * key AND both budgets an automatic call must hold are configured: the person's share (AI_BUDGET_PERSON_DAILY_USD or
 * AI_BUDGET_PERSON_MONTHLY_USD) and the platform total (AI_BUDGET_DAILY_USD or AI_BUDGET_MONTHLY_USD). Without one of
 * them every automatic call would be refused (`requireHold`), so the add must not answer `autoProfile: true`: the
 * client would then ask nothing and nobody would write the profile. Said once per server instance when the switch is
 * on but this is not; names only, never a value.
 */
export function autoProfileCanRun(): boolean {
  if (!getAutoProfile()) return false;
  const budget = getAiBudgetEnv();
  const missing = [
    ...(getAiEnv().apiKey === null ? ["OPENAI_API_KEY"] : []),
    ...(budget.personDailyUsdMicro === null && budget.personMonthlyUsdMicro === null
      ? ["AI_BUDGET_PERSON_DAILY_USD|AI_BUDGET_PERSON_MONTHLY_USD"]
      : []),
    ...(budget.dailyUsdMicro === null && budget.monthlyUsdMicro === null
      ? ["AI_BUDGET_DAILY_USD|AI_BUDGET_MONTHLY_USD"]
      : []),
  ];
  if (missing.length === 0) return true;
  if (!saidAutoProfileCannotRun) {
    saidAutoProfileCannotRun = true;
    logWarn("auto_profile_cannot_run", { missing: missing.join(",") });
  }
  return false;
}

let reportedUnknownParts = "";

/**
 * Which Sommelier V1+ parts are on in this deployment (CELLR_SOMMELIER, comma list; packages/domain
 * sommelier-parts.ts). Unset or empty: none, and V1 answers exactly as before. Not part of CELLR_FEATURES, so `all`
 * there never turns a part on. A name that is not a part is ignored and logged once per value, by name only.
 */
export function getSommelierParts(): SommelierParts {
  const parts = parseSommelierParts(process.env.CELLR_SOMMELIER);
  const unknown = parts.unknown.join(",");
  if (unknown && unknown !== reportedUnknownParts) {
    reportedUnknownParts = unknown;
    logWarn("sommelier_parts_unknown", { names: unknown });
  }
  return parts;
}

/**
 * Optional settings of the health monitor (System Intelligence sprint 2, docs/sprints/system-health/OPERATIONS.md).
 * Every one may be unset: what it switches on then shows `unknown` (not configured), never healthy, and nothing
 * else changes. Server only; none of these values is ever shown or logged.
 */
export interface HealthEnv {
  /** Bearer token for GET /api/health/ready (an external uptime check). Null = that endpoint answers 404. */
  readyToken: string | null;
  /**
   * The secret that starts a probe round (GET /api/cron/health), held by whatever triggers rounds (an external
   * uptime provider). Its own secret, so that caller cannot also start the drink-reminder cron; null = the round
   * falls back to CRON_SECRET. At least 16 characters.
   */
  roundSecret: string | null;
  /**
   * An https URL the monitor calls after every recorded round: a dead man's switch at an external uptime provider,
   * which alerts when the calls stop. Null = no call.
   */
  pingUrl: string | null;
  /** CI status of the main branch from GitHub Actions: "owner/repo" and a read-only token. Null = not configured. */
  github: { repo: string; token: string } | null;
  /** The newest production deployment from Vercel: project id, team id and a read token. Null = not configured. */
  vercel: { projectId: string; teamId: string | null; token: string } | null;
}

export function getHealthEnv(): HealthEnv {
  const clean = (v: string | undefined) => v?.trim() || null;
  const httpsUrl = (v: string | null) => {
    if (!v) return null;
    try {
      const u = new URL(v);
      return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
    } catch {
      return null;
    }
  };
  const repo = clean(process.env.CELLR_HEALTH_GITHUB_REPO);
  const githubToken = clean(process.env.CELLR_HEALTH_GITHUB_TOKEN);
  const projectId = clean(process.env.CELLR_HEALTH_VERCEL_PROJECT_ID);
  const vercelToken = clean(process.env.CELLR_HEALTH_VERCEL_TOKEN);
  const readyToken = clean(process.env.CELLR_HEALTH_READY_TOKEN);
  const roundSecret = clean(process.env.CELLR_HEALTH_ROUND_SECRET);
  return {
    // a short token would be guessable: refuse it rather than guard the endpoint weakly
    readyToken: readyToken && readyToken.length >= 24 ? readyToken : null,
    roundSecret: roundSecret && roundSecret.length >= 16 ? roundSecret : null,
    pingUrl: httpsUrl(clean(process.env.CELLR_HEALTH_PING_URL)),
    github:
      repo &&
      githubToken &&
      /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) &&
      !repo.split("/").some((part) => part === "." || part === "..")
        ? { repo, token: githubToken }
        : null,
    vercel:
      projectId && vercelToken && /^[A-Za-z0-9_-]+$/.test(projectId)
        ? {
            projectId,
            teamId: /^[A-Za-z0-9_-]+$/.test(clean(process.env.CELLR_HEALTH_VERCEL_TEAM_ID) ?? "")
              ? clean(process.env.CELLR_HEALTH_VERCEL_TEAM_ID)
              : null,
            token: vercelToken,
          }
        : null,
  };
}

/**
 * Who may scan a batch here, and the scan allowance per plan (CELLR_BULK_SCAN: open | premium;
 * CELLR_BULK_SCAN_INTRO_BATCHES; CELLR_SCAN_ALLOWANCE_FREE / CELLR_SCAN_ALLOWANCE_PREMIUM). Unset changes nothing:
 * batch scanning open to everyone, 200 readings an hour. The rule and its reasons: lib/scan-bulk-gate.ts.
 */
export function getScanGate(): ScanGate {
  return scanGateIn(process.env);
}

/**
 * Who runs CELLR, as the privacy policy, terms and support page name them. Not decided yet, so read from the
 * environment and never written in the repository: CELLR_LEGAL_NAME (the person or business responsible) and
 * CELLR_CONTACT_EMAIL (the address for support, privacy questions and deletion requests), both required, and,
 * optional, CELLR_LEGAL_REGISTRATION (a business registration number, such as a Chamber of Commerce number), left out
 * of the pages when unset. The owner's decision (2026-12-23): only the name and the contact e-mail are shown
 * publicly; no postal address and no phone number on the website, so there is no variable for either. While the name
 * or the e-mail address is missing the pages say they are a draft and ask search engines not to index them.
 */
export interface LegalIdentity {
  name: string | null;
  email: string | null;
  registration: string | null;
  /** True while a required detail (the name or the e-mail address) is missing. */
  draft: boolean;
}

export function getLegalIdentity(): LegalIdentity {
  const clean = (v: string | undefined) => v?.trim() || null;
  const name = clean(process.env.CELLR_LEGAL_NAME);
  const rawEmail = clean(process.env.CELLR_CONTACT_EMAIL);
  // a value that is not an e-mail address is treated as missing, never shown as a link
  const email = rawEmail && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(rawEmail) ? rawEmail : null;
  const registration = clean(process.env.CELLR_LEGAL_REGISTRATION);
  return { name, email, registration, draft: !name || !email };
}

/**
 * The public website (docs/PUBLIC-WEBSITE.md): its own address (CELLR_SITE_URL), whether search engines may index the
 * four public pages (CELLR_PUBLIC_INDEXING=on, and only on production) and the app's page in the App Store
 * (CELLR_APP_STORE_URL). Unset: no address is claimed, nothing is indexed and no App Store button is shown. The rule
 * and its reasons: lib/public-site.ts, which next.config.ts also reads for the header every answer carries.
 */
export function getPublicSite(): PublicSite {
  return publicSiteIn(process.env);
}

/**
 * What the public pages say about creating an account (CELLR_SIGNUP_TEXTS: "open" and the day, or the invite-only texts). Texts
 * only: access is the database's sign-up list, and nothing here opens or closes it (docs/OPEN-SIGNUP.md).
 */
export function getSignupTexts(): SignupTexts {
  return signupTextsIn(process.env);
}
