import "server-only";
import en from "../../messages/en.json";
import nl from "../../messages/nl.json";
import { pickLocale, type Locale } from "@cellr/domain";

const MESSAGES: Record<Locale, typeof en> = { en, nl };

/**
 * The texts for something the server says by itself, outside a page: a notification, a sentence of the sommelier. In the
 * language of the account it is for (docs/LANGUAGE.md); another language than CELLR's is English.
 */
export function messagesFor(locale: string | null | undefined): {
  locale: Locale;
  messages: typeof en;
} {
  const own = pickLocale([locale]);
  return { locale: own, messages: MESSAGES[own] };
}
