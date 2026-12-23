import type { WineConsent } from "../../api/consent";
import type { Translate } from "../places/copy";

/**
 * THE CONSENT'S WORDS that are built from data: the status line of Profile's "Label reading" row and of the consent
 * screen. The words are the shared catalogue's (`aiConsent`, `errors.known`), and the app's own
 * (`mobile.consent`) only for what only the app says. copy.test.ts checks them in English and Dutch.
 */

/** "Allowed since 22 December 2026", in the person's language. */
export function dateOf(iso: string, locale: string): string | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).format(
    at,
  );
}

/** Where the person's consent stands, in one line. */
export function consentStatusText(
  t: Translate,
  consent: WineConsent,
  unsure: boolean,
  locale: string,
): string {
  if (consent.kind === "unknown") return t("errors.known.aiConsentNotYet");
  if (consent.kind === "unreadable") return t("mobile.consent.unreadable");
  if (unsure) return t("mobile.consent.unsure");
  const { view } = consent;
  // the server cannot record a choice yet (no consent generation): that is what matters now
  if (view.generation === null) return t("errors.known.aiConsentNotYet");
  switch (view.status) {
    case "given": {
      const date = view.givenAt ? dateOf(view.givenAt, locale) : null;
      // the server always dates a consent; without a readable date it still says that it is allowed
      return t("aiConsent.statusGiven", { date: date ?? "—" });
    }
    case "withdrawn":
      return t("aiConsent.statusWithdrawn");
    case "outdated":
      return t("aiConsent.statusOutdated");
    default:
      return t("aiConsent.statusNone");
  }
}
