import { LOCALE_COOKIE, type Locale } from "./config";

/** Remembers the language in the browser for a year (the server reads it on every page). */
export function rememberLocale(locale: Locale): void {
  try {
    document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
  } catch {
    // cookies blocked: the language simply stays as it is
  }
}

/**
 * Signing out: the language was that person's. The browser's own decides again (request.ts), also for whoever makes an
 * account here next, whose language is the one they see (features/account/onboarding-flow.tsx).
 */
export function forgetLocale(): void {
  try {
    document.cookie = `${LOCALE_COOKIE}=; path=/; max-age=0; samesite=lax`;
  } catch {
    // cookies blocked: there is none
  }
}
