import "server-only";
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { DomainError, type PinStatus } from "@cellr/domain";
import { isMissingTable } from "@/server/db/errors";
import { createServiceClient } from "./client";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

// ~50 ms per check on a server: nothing for a person, slow for anyone holding a copy of the hashes.
const PARAMS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 32;

const NOT_READY =
  "The PIN needs one more database step before it works. See docs/SETUP.md, “Updating the database”.";

/** "scrypt$N$r$p$salt$hash", so the cost can be raised later without breaking stored PINs. */
export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(pin, salt, KEYLEN, PARAMS);
  return [
    "scrypt",
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString("base64url"),
    hash.toString("base64url"),
  ].join("$");
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(pin, Buffer.from(salt, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: PARAMS.maxmem,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * A fixed hash to check against when there is no PIN to check, so "no such PIN" costs one scrypt like "wrong PIN"
 * does, the first time included. It is the hash of 32 random bytes that were thrown away: no PIN matches it.
 */
const DECOY_HASH =
  "scrypt$16384$8$1$ngL3_IV1V7hc-s-eD9r8LQ$srQ8ruz4o6XJFW1Zy9dX_eJ2Rz_zro0Dz62jefYSmpg";
const NOBODY = "00000000-0000-0000-0000-000000000000";

const service = () => {
  const db = createServiceClient();
  if (!db) throw new DomainError("INTERNAL", "Signing in with a PIN is not configured here.");
  return db;
};

/** Any database error in a PIN step refuses: never a session, never a hint. Only its name and code are kept. */
function refused(error: { code?: string; message?: string }): DomainError {
  return new DomainError("INTERNAL", undefined, {
    retryable: true,
    cause: { name: "PinDatabaseError", code: error.code },
  });
}

/** The caller's Supabase Auth session (its id from the verified access token), for the proofs it may hold. */
export interface SignInProof {
  sessionId: string | null;
}

const proofArgs = (userId: string, proof: SignInProof) => ({
  p_user: userId,
  // No session id: a value no proof is ever recorded for (pin_change_allowed).
  p_session: proof.sessionId ?? NOBODY,
});

/** Five finished wrong attempts lock the PIN (migration 0083): the row stays, and it is never checked again. */
const LOCKED_AT = 5;

/**
 * Is there a usable PIN for this person (and can there be one yet)? `locked`: there is one, but five wrong attempts
 * finished (or were left open) and locked it, so it can never be used; only a new PIN set with an e-mail code replaces
 * it. With a proof: may this session set or change it now, without confirming an e-mail code first (`confirmed`)?
 */
export async function pinStatus(userId: string, proof?: SignInProof): Promise<PinStatus> {
  const db = createServiceClient();
  if (!db) return { ready: false, enabled: false };
  const { data, error } = await db
    .from("account_pins")
    .select("failed")
    .eq("user_id", userId)
    .maybeSingle();
  if (error && isMissingTable(error)) return { ready: false, enabled: false };
  if (error) throw error;
  const locked = data !== null && data.failed >= LOCKED_AT;
  const state = { enabled: data !== null && !locked, ...(locked ? { locked: true } : {}) };
  if (!proof) return { ready: true, ...state };
  const allowed = await db.rpc("pin_change_allowed", proofArgs(userId, proof));
  if (allowed.error && (isMissingTable(allowed.error) || allowed.error.code === "PGRST202")) {
    return { ready: false, ...state };
  }
  if (allowed.error) throw refused(allowed.error);
  return { ready: true, ...state, confirmed: allowed.data === true };
}

/**
 * Sets or replaces the PIN (a locked one too), only for a session that holds a proof of an e-mail code the server
 * verified in the last 10 minutes (`pin_set`, migration 0083, checks and writes in one statement). Otherwise
 * REAUTH_REQUIRED, and nothing changes.
 */
export async function setPin(userId: string, pin: string, proof: SignInProof): Promise<void> {
  const { data, error } = await service().rpc("pin_set", {
    ...proofArgs(userId, proof),
    p_pin_hash: await hashPin(pin),
  });
  if (error && (isMissingTable(error) || error.code === "PGRST202")) {
    throw new DomainError("INTERNAL", NOT_READY);
  }
  if (error) throw refused(error);
  if (data !== true) throw new DomainError("REAUTH_REQUIRED");
}

/** Removing a PIN needs no e-mail code: it only takes a way in away, and the e-mail code always remains. */
export async function removePin(userId: string): Promise<void> {
  const { error } = await service().from("account_pins").delete().eq("user_id", userId);
  if (error && !isMissingTable(error)) throw error;
}

/**
 * The server verified an e-mail code for this person, and it started (sign-in) or confirmed (step-up) this session:
 * it may set a PIN for the next 10 minutes.
 */
export async function recordPinProof(userId: string, sessionId: string): Promise<void> {
  const { error } = await service().rpc("pin_proof_record", {
    p_user: userId,
    p_session: sessionId,
  });
  if (error) throw refused(error);
}

/** Spends one of this person's e-mail code requests (3 per 15 minutes) or confirmations (5 per 15 minutes). */
export async function spendPinStepUp(userId: string, step: "code" | "confirm"): Promise<void> {
  const { data, error } = await service().rpc("pin_step_up_allowed", {
    p_user: userId,
    p_step: step,
  });
  if (error) throw refused(error);
  if (data !== true) throw new DomainError("RATE_LIMITED", undefined, { retryable: true });
}

/**
 * Checks a PIN, in three steps that every attempt takes, whatever the account (migration 0083):
 *  1. `pin_attempt_begin` spends the anonymous budgets (per source, and global) before anything is looked up, then
 *     reserves this attempt (its own id) against the person's PIN BEFORE it is checked, so parallel guesses cannot
 *     pass five;
 *  2. one scrypt: against the stored hash, or against a fixed decoy when there is nothing to check;
 *  3. `pin_attempt_finish` for that attempt, which says yes only for a right PIN whose hash is still the one checked
 *     (not changed or removed meanwhile) and not locked; wrong: one more failure, and the fifth locks the PIN.
 * Right: a one-time sign-in token for that person, made only after that yes, and only for the same person (`linkFor`).
 * Wrong, or no PIN for that email, or the account changed hands since the check: null.
 * A used-up budget is RATE_LIMITED, decided before the lookup, so it says nothing about the account. Any database
 * error is INTERNAL: never a session.
 *
 * `source`: the caller's address as the platform saw it (`clientSource`), or null when the server cannot know it;
 * only the global budget then applies.
 */
export async function checkPin(
  email: string,
  pin: string,
  source: string | null,
): Promise<{ tokenHash: string; userId: string } | null> {
  const db = service();
  const begun = await db.rpc("pin_attempt_begin", { p_email: email, p_source: source ?? "" });
  if (begun.error) throw refused(begun.error);
  const row = begun.data[0];
  if (!row) throw refused({ code: "no_outcome" });
  if (row.outcome === "limited")
    throw new DomainError("RATE_LIMITED", undefined, { retryable: true });
  const checking =
    row.outcome === "check" && row.user_id && row.pin_hash && row.attempt ? row : null;

  const right = await verifyPin(pin, checking?.pin_hash ?? DECOY_HASH);

  const finished = await db.rpc("pin_attempt_finish", {
    p_attempt: checking?.attempt ?? NOBODY,
    p_pin_hash: checking?.pin_hash ?? DECOY_HASH,
    p_ok: right && checking !== null,
  });
  if (finished.error) throw refused(finished.error);
  if (!checking || finished.data !== true) return null;
  return linkFor(db, checking.user_id);
}

const authFailure = (error: { code?: string | undefined; status?: number | undefined }) =>
  new DomainError("INTERNAL", undefined, {
    retryable: true,
    cause: { name: "AuthError", code: error.code, status: error.status },
  });

/**
 * A one-time sign-in token for exactly this person. The PIN was checked for a person (user id), but Supabase Auth
 * makes the link by e-mail address: so the address is the one the person has now, read by id, and the link Auth made
 * must be for that same id. An account deleted since the check (and perhaps made again under its address), or an
 * address moved to someone else in between, gives null: no token, so no session and no cookie. The caller checks the
 * person once more on the session the token gives (`exchangeTokenHash`).
 */
async function linkFor(
  db: ReturnType<typeof service>,
  userId: string,
): Promise<{ tokenHash: string; userId: string } | null> {
  const found = await db.auth.admin.getUserById(userId);
  if (found.error) {
    if (found.error.status === 404 || found.error.code === "user_not_found") return null;
    throw authFailure(found.error);
  }
  const email = found.data.user?.email;
  if (found.data.user?.id !== userId || !email) return null;
  const link = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error) throw authFailure(link.error);
  // A token for anyone else is never used (it expires unused): nobody gets it.
  if (link.data.user?.id !== userId) return null;
  return { tokenHash: link.data.properties.hashed_token, userId };
}
