/**
 * What the public texts say about creating an account (docs/OPEN-SIGNUP.md): "invite" while CELLR is invite-only,
 * "open" once anyone may sign up. Words only. Who may create an account is decided by the database alone (the
 * trigger on private.allowed_signups, migration 0007): nothing that lets somebody in, or keeps them out, reads this.
 */
export type SignupTexts =
  | { say: "invite" }
  /** `since`: the day the texts changed (YYYY-MM-DD), so the pages whose text it is can say when. */
  | { say: "open"; since: string };

/**
 * CELLR_SIGNUP_TEXTS: "open" and the day it happens ("open 2027-01-31"). Anything else, and unset, keeps the
 * invite-only texts; so does "open" without a real day, because the terms would then change without saying when.
 */
export function signupTextsIn(env: Readonly<Record<string, string | undefined>>): SignupTexts {
  const since = /^open (\d{4}-\d{2}-\d{2})$/.exec(env.CELLR_SIGNUP_TEXTS?.trim() ?? "")?.[1];
  return since && realDay(since) ? { say: "open", since } : { say: "invite" };
}

function realDay(day: string): boolean {
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day); // no 31 February
}
