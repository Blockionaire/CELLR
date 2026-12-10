import "server-only";
import { getPrivacyLedgerEnv } from "@/server/env";
import { ledgerConfigIn, type LedgerConfig } from "./config";

/** The ledger's configuration from this deployment's environment (config.ts says what each name means). */
export const getLedgerConfig = (): LedgerConfig => ledgerConfigIn(getPrivacyLedgerEnv());
