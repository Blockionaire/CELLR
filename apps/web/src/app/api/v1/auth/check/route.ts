import { SIGN_IN_CHECK, type SignInCheckAnswer } from "@cellr/domain";
import { getTurnstileSiteKey } from "@/server/env";
import { open } from "@/server/http";

/**
 * GET → `{ check }`: null when a code can be asked for as it is, or the robot check that comes first
 * (docs/OPEN-SIGNUP.md). The iPhone app asks this before every code; an app too old for the check named here says so.
 * Public, and the same for everyone: it says nothing about an address or an account.
 */
export const GET = open(async (): Promise<SignInCheckAnswer> => ({
  check: getTurnstileSiteKey() ? SIGN_IN_CHECK : null,
}));
