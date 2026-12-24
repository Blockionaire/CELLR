/**
 * What the public texts say about creating an account (docs/OPEN-SIGNUP.md): "invite" while CELLR is invite-only,
 * "open" once anyone may sign up. Words only. Who may create an account is decided by the database alone (the
 * trigger on private.allowed_signups, migration 0007): nothing that lets somebody in, or keeps them out, reads this.
 */
export type SignupTexts = "invite" | "open";

/** CELLR_SIGNUP_TEXTS: exactly "open"; anything else, and unset, keeps the invite-only texts. */
export const signupTextsIn = (env: Readonly<Record<string, string | undefined>>): SignupTexts =>
  env.CELLR_SIGNUP_TEXTS?.trim() === "open" ? "open" : "invite";
