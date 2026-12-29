import {
  CreateHouseholdSchema,
  JoinHouseholdSchema,
  knownMessage,
  UpdateProfileSchema,
  type KnownKey,
  type Me,
} from "@cellr/domain";
import { ApiError } from "../../api/client";
import { errorText, type Translate } from "../places/copy";

/**
 * ONBOARDING'S STEPS (WP7), for someone signed in whose `GET /me` names no active household (the root layout's
 * guard). The web asks the age, the household and the name, in the same words and in that order
 * (apps/web/src/features/account/onboarding-flow.tsx); here the household comes last, because the guard moves the person
 * on to Home as soon as there is one:
 *
 * 1. `age`: "I am 18 or older", required to go on. Nothing on the server records it today (`profiles` has no column
 *    for it, and `PATCH /me` takes only a name and a language), and the app keeps nothing of it either: it is asked
 *    again whenever onboarding opens. README, "Home and onboarding", says what recording it would take.
 * 2. `name`: what to call the person (`PATCH /me`), skipped when they have one already.
 * 3. `list`: whether there is a list to bring over, which only the app asks. Nothing is sent or read here: yes opens the
 *    import once there is a household (list-wish.ts), "not now" goes on, and the import stays within reach under Profile
 *    and in an empty cellar. It names the one app whose backup can be read.
 * 4. `household`: start one, join one with an invite code, or open one they already belong to.
 */

export type Step = "age" | "name" | "list" | "household";

export function onboardingSteps(me: Pick<Me, "displayName">): Step[] {
  return me.displayName ? ["age", "list", "household"] : ["age", "name", "list", "household"];
}

/** The step after `step`, or the last one. */
export function nextStep(steps: readonly Step[], step: Step): Step {
  return steps[Math.min(steps.indexOf(step) + 1, steps.length - 1)]!;
}

/** A form that cannot be sent as it is: the domain's own sentence for it, as a key of `errors.known`. */
export type Check<T> = { ok: true; value: T } | { ok: false; key: KnownKey | null };

/** A schema's `safeParse` answer, as much of it as is read here (the app does not depend on zod itself). */
type Parsed<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: readonly { message: string }[] } };

function checked<T>(result: Parsed<T>): Check<T> {
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, key: knownMessage(result.error.issues[0]?.message) };
}

/** The name, trimmed, as `PATCH /me` takes it ("Give yourself a name."). */
export const checkName = (name: string): Check<{ displayName: string }> =>
  checked(UpdateProfileSchema.safeParse({ displayName: name })) as Check<{ displayName: string }>;

/**
 * A household's name, trimmed, with its currency (EUR when none is given), as `POST /households` takes it. The
 * screen offers the iPhone's own currency first (`startingCurrency`).
 */
export const checkHouseholdName = (
  name: string,
  currency?: string,
): Check<{ name: string; currency: string }> =>
  checked(CreateHouseholdSchema.safeParse({ name, currency }));

/** An invite code however it was typed ("ABCD-EF01-2345", spaces), as `POST /households/join` takes it. */
export const checkCode = (code: string): Check<{ code: string }> =>
  checked(JoinHouseholdSchema.safeParse({ code }));

/** A check that failed, in words ("Invite codes have 12 letters and numbers."). */
export const checkText = (t: Translate, key: KnownKey | null): string =>
  key ? t(`errors.known.${key}`) : t("errors.VALIDATION");

/**
 * A write of onboarding that failed, in the person's words. A refused invite code gets the app's own sentence: the
 * server answers a wrong, an expired and a used-up code alike, on purpose, so the sentence names all three. Null
 * when the session ended (the screen is going away).
 */
export function failureText(t: Translate, error: unknown): string | null {
  if (error instanceof ApiError && error.code === "INVITE_INVALID")
    return t("mobile.onboarding.household.codeInvalid");
  return errorText(t, error);
}
