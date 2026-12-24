import { z } from "zod";
import { RobotCheckTokenSchema } from "./robot-check";

/** Email is the identity. Normalised so "Joost@Example.com " and "joost@example.com" are one person. */
export const EmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

/**
 * How long a code from the sign-in email may be: the one place that says so, for the server, the web and the app.
 * `min` and `max` are what is accepted. `sent` is what Supabase Auth sends today (its "Email OTP length"); it only
 * decides when the web's form sends a code by itself, and the example in an empty field. To change the length, follow
 * docs/SETUP.md §3: every version of the app in use has to accept it first.
 */
export const SIGN_IN_CODE = { min: 6, max: 8, sent: 6 } as const;

/** What a field for the code holds at most: every digit, with a space or a dash between each two. */
export const SIGN_IN_CODE_FIELD_LENGTH = 2 * SIGN_IN_CODE.max - 1;

/** The example an empty field shows. */
export const SIGN_IN_CODE_EXAMPLE = "12345678".slice(0, SIGN_IN_CODE.sent);

const withoutSeparators = (typed: string) => typed.replace(/[\s-]+/g, "");
const CODE_PATTERN = new RegExp(`^\\d{${SIGN_IN_CODE.min},${SIGN_IN_CODE.max}}$`);

/** The code from the sign-in email. People paste "123 456" or "123-456"; accept it. */
export const OtpCodeSchema = z
  .string()
  .transform(withoutSeparators)
  .pipe(z.string().regex(CODE_PATTERN, "Enter the whole code from your email."));

/**
 * May a form send what is typed so far without waiting for the button? Only when no more digits can be expected: at
 * the length that is sent today, or at the longest there is. In between, somebody may still be typing, and every code
 * that is sent too early uses up a try.
 */
export function isCompleteSignInCode(typed: string): boolean {
  const code = withoutSeparators(typed);
  return (
    CODE_PATTERN.test(code) &&
    (code.length === SIGN_IN_CODE.sent || code.length === SIGN_IN_CODE.max)
  );
}

/** `captchaToken`: the robot check's token, when there is a check (./robot-check). Without one, Supabase Auth decides. */
export const OtpRequestSchema = z.object({
  email: EmailSchema,
  captchaToken: RobotCheckTokenSchema.optional(),
});
export const OtpVerifySchema = z.object({ email: EmailSchema, code: OtpCodeSchema });

export type OtpRequest = z.infer<typeof OtpRequestSchema>;
export type OtpVerify = z.infer<typeof OtpVerifySchema>;

// ---- Sign-in PIN ------------------------------------------------------------------------------------------

/** The PINs anyone would try first: one digit six times, a straight run, or a short pattern repeated. */
export function isGuessablePin(pin: string): boolean {
  const d = [...pin].map(Number);
  const steps = new Set(d.slice(1).map((x, i) => (x - d[i]! + 10) % 10));
  if (steps.size === 1 && (steps.has(0) || steps.has(1) || steps.has(9))) return true; // 111111, 123456, 987654
  if (pin.slice(0, 2).repeat(3) === pin || pin.slice(0, 3).repeat(2) === pin) return true; // 121212, 123123
  return false;
}

const SixDigits = z.string().regex(/^\d{6}$/, "Enter 6 digits.");

/** A new PIN: 6 digits, and not one that is easy to guess. */
export const PinSchema = SixDigits.refine(
  (p) => !isGuessablePin(p),
  "Choose a PIN that is harder to guess.",
);
export const SetPinSchema = z.object({ pin: PinSchema });
export const PinSignInSchema = z.object({ email: EmailSchema, pin: SixDigits });
export type PinSignIn = z.infer<typeof PinSignInSchema>;
/** `POST /api/v1/me/pin/code`: nothing but the robot check's token, when there is a check. An empty body will do. */
export const PinStepUpRequestSchema = z.object({ captchaToken: RobotCheckTokenSchema.optional() });
/** `POST /api/v1/me/pin/confirm`: the code sent by `POST /api/v1/me/pin/code`, before a PIN may be set or changed. */
export const PinStepUpConfirmSchema = z.object({ code: OtpCodeSchema });

export interface PinStatus {
  /** False until the database step for the PIN has been taken. */
  ready: boolean;
  /** A PIN that can be used to sign in. */
  enabled: boolean;
  /**
   * There is a PIN, but five wrong tries are counted and it can no longer be used (`enabled` is false). Setting a new
   * PIN replaces it.
   */
  locked?: boolean;
  /**
   * May this session set or change the PIN now, without first confirming a code sent by email? True only for a
   * session for which CELLR's server verified an email code in the last 10 minutes: at sign-in with the code, or by
   * confirming one for the PIN. Only `GET /api/v1/me/pin` says; a PIN sign-in never counts.
   */
  confirmed?: boolean;
}

// ---- Native PIN sign-in (docs/mobile/NATIVE-AUTH-CONTRACT.md, S4) -----------------------------------------

/**
 * The header a native client sends to `POST /api/v1/auth/pin` to get its session in the body instead of in cookies.
 * It is not a CORS-safelisted header, so a page on another site cannot send it without a preflight, which CELLR never
 * grants. The server also refuses it on any request that looks like a browser's (an Origin, a Cookie, Sec-Fetch-*).
 */
export const NATIVE_CLIENT_HEADER = "x-cellr-client";
export const NATIVE_CLIENT_VALUE = "native";

/** What a native PIN sign-in answers: a Supabase session for the client to adopt and renew itself. */
export const NativePinSessionSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  /** Seconds since the epoch, as Supabase Auth gives it. */
  expires_at: z.number().int().positive(),
});
export type NativePinSession = z.infer<typeof NativePinSessionSchema>;
