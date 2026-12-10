import "server-only";
import { timingSafeEqual } from "node:crypto";
import { getCronSecret } from "@/server/env";
import { jsonResponse } from "@/server/http-response";
import { logError } from "@/server/log";
import { privacyGate, privacyLedgerConfig, runRelay } from "./index";

/**
 * The relay's scheduled pass (vercel.json, daily just after midnight UTC to seal the day before; the owner's uptime
 * provider may call it as often as every ten minutes, like /api/cron/health). Needs CRON_SECRET. Answers with counts
 * only. Refused while the release gate is closed: a restored database must not write to the ledger before it is
 * certified.
 */
export async function handleLedgerCron(request: Request): Promise<Response> {
  const secret = getCronSecret();
  if (!secret) return jsonResponse({ error: "Scheduled jobs are not set up (CRON_SECRET)." }, 503);
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    return jsonResponse({ error: "Not allowed." }, 401);
  if (!privacyLedgerConfig().enabled) return jsonResponse({ enabled: false });
  if (!(await privacyGate()).open) return jsonResponse({ enabled: true, held: true }, 503);
  try {
    return jsonResponse({ enabled: true, ...(await runRelay()) });
  } catch (error) {
    logError("privacy_ledger_cron_failed", error);
    return jsonResponse({ enabled: true, failed: true }, 502);
  }
}
