/**
 * Where deleting the account lives. Every signed-in person can reach it (App Store guideline 5.1.1(v)): from Profile
 * with a household, and from onboarding without an active one (before the 18+ step, having stopped halfway, or after
 * losing the last household). Each route lies inside the group the root layout's guard opens for that person
 * (src/app/_layout.tsx), and both show the same screen (delete-account-screen.tsx); routes.test.ts holds them to it.
 */
export const DELETE_ACCOUNT_ROUTES = {
  /** In the Profile tab: signed in with an active household. */
  profile: "/profile/delete-account",
  /** In onboarding's own stack: signed in, no active household. */
  onboarding: "/onboarding/delete-account",
} as const;

/** A household's own screen, where its members are removed or it is deleted (Profile only). */
export const HOUSEHOLD_ROUTE = "/profile/household";
