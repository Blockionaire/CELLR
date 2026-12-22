/**
 * Consent to send label photos to the AI provider, which reads their text (native app plan, WP3). Stored per person by the
 * server (migration 20270101000082), never shared with the household, and withdrawable.
 *
 * The person agrees to one version of the consent text. When the text changes in a way that needs asking again
 * (another provider, more data sent, another purpose), bump AI_CONSENT_VERSION: everyone who agreed to an older
 * version is then asked again, because their consent is no longer `current`. A correction of wording that changes
 * nothing for the person keeps the version.
 *
 * Version "2026-12-22" covers: a label photo taken or chosen for a scan is sent to OpenAI, which reads the label to
 * recognise the wine. The text a client shows must say at least that. (Label text read on the device goes only to
 * CELLR's own server, for a lookup in its wine list; the Sommelier and wine profiles, which send more, are not
 * covered by this version.)
 */
export const AI_CONSENT_VERSION = "2026-12-22";

/** Same rule as the database's check on ai_consents.text_version. */
export const AI_CONSENT_VERSION_PATTERN = /^[a-z0-9][a-z0-9.-]{0,31}$/;

/** What is stored for a person (null when they were never asked). */
export interface AiConsentRecord {
  version: string;
  givenAt: string;
  withdrawnAt: string | null;
}

/** What GET /me returns about the person's AI consent. */
export interface AiConsentView {
  /** True only when the person agreed to the current text and has not withdrawn: a client may send label data. */
  current: boolean;
  /** "none": never asked. "given": agreed to the current text. "outdated": agreed to an older text. */
  status: "none" | "given" | "withdrawn" | "outdated";
  /** The text version they agreed to (also after withdrawing), or null. */
  version: string | null;
  givenAt: string | null;
  withdrawnAt: string | null;
  /** The version a new consent must name: the text a client shows before it asks. */
  requiredVersion: string;
}

export function aiConsentView(
  record: AiConsentRecord | null,
  requiredVersion: string = AI_CONSENT_VERSION,
): AiConsentView {
  const base = { requiredVersion };
  if (!record)
    return {
      ...base,
      current: false,
      status: "none",
      version: null,
      givenAt: null,
      withdrawnAt: null,
    };
  const status = record.withdrawnAt
    ? "withdrawn"
    : record.version === requiredVersion
      ? "given"
      : "outdated";
  return {
    ...base,
    current: status === "given",
    status,
    version: record.version,
    givenAt: record.givenAt,
    withdrawnAt: record.withdrawnAt,
  };
}

/** True when the person's stored consent covers sending label data now. */
export function hasCurrentAiConsent(record: AiConsentRecord | null): boolean {
  return aiConsentView(record).current;
}
