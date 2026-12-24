"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import type { Locale } from "./config";

/**
 * Keeps `<html lang>` true when a link leads from one public page to another without loading a new document: the root
 * layout, which writes it for the first page (page-language.ts), does not run again then. Leaving the page puts the
 * visitor's own language back.
 */
export function DocumentLanguage({ lang }: { lang: Locale }) {
  const own = useLocale();
  useEffect(() => {
    document.documentElement.lang = lang;
    return () => {
      document.documentElement.lang = own;
    };
  }, [lang, own]);
  return null;
}
