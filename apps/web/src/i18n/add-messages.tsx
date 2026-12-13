"use client";

import { useMemo } from "react";
import {
  NextIntlClientProvider,
  useLocale,
  useMessages,
  type AbstractIntlMessages,
} from "next-intl";
import { mergeMessages } from "./merge-messages";

/**
 * Adds translations to those the layers above already handed over, for the client components inside. A provider
 * of next-intl inside another replaces its messages; this one keeps them, so a page sends only what is its own.
 * Time zone, formats and the moment of rendering come from the provider above.
 */
export function AddMessages({
  messages,
  children,
}: {
  messages: AbstractIntlMessages;
  children: React.ReactNode;
}) {
  const locale = useLocale();
  const above = useMessages();
  const all = useMemo(() => mergeMessages(above, messages), [above, messages]);
  return (
    <NextIntlClientProvider locale={locale} messages={all}>
      {children}
    </NextIntlClientProvider>
  );
}
