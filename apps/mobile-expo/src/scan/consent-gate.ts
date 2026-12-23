/**
 * THE AI CONSENT GATE: the one place that decides whether a label photo may be sent to be read
 * (docs/mobile/NATIVE-APP-PLAN.md §3, WP3; App Review guideline 5.1.2(i): ask before personal data goes to a
 * third-party AI). The scan flow asks it right before the photo's files are read for the upload (scan/flow.ts,
 * `read`), every time, also for "Try again" and "Read it again". When it answers "needed", nothing is read or sent:
 * the draft says `consentNeeded`, and the scanner leads to the consent screen (`/consent`).
 *
 * Until WP3 is in, consent is not asked: every photo may be sent, and the scanner shows the web's own notice that
 * the photo goes to the AI partner (`scan.privacy`). To switch consent on, WP3 replaces `aiConsentGate` below (for
 * instance with one that reads `me.aiConsentAt` from the query cache, or asks `GET /me`), and the scanner's
 * "consent needed" state does the rest. Nothing else in the scanner changes.
 */

export type ConsentAnswer = "granted" | "needed";

export interface AiConsentGate {
  /** Asked right before a label photo of this person would be sent to be read. */
  beforeSendingPhoto(userId: string): ConsentAnswer | Promise<ConsentAnswer>;
}

/** Until WP3: consent is not asked yet, so every photo may be sent. */
export const aiConsentGate: AiConsentGate = {
  beforeSendingPhoto: () => "granted",
};
