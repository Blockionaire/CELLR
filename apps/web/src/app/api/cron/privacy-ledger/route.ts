import { handleLedgerCron } from "@/server/privacy-ledger/cron";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET → one pass of the Privacy Recovery Ledger's relay (and the day's seal). The scheduler only, with CRON_SECRET. */
export const GET = (request: Request) => handleLedgerCron(request);
