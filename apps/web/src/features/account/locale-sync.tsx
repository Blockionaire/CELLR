"use client";

import { useLocale } from "next-intl";
import { useEffect } from "react";
import { isLocale } from "@/i18n/config";
import { rememberLocale } from "@/i18n/client";

const FOLLOWED = "cellr-locale-sync";

/**
 * The profile is the truth for a signed-in person: on a device that shows another language (a new phone,
 * a cleared cookie, changed since in the app), switch to the profile's. Answers whether the page must be loaded
 * again. Guarded so a browser that refuses cookies can't loop: the same language is tried once, until the page and the
 * profile agreed again.
 */
export function followProfile(profileLocale: string, active: string): boolean {
  if (!isLocale(profileLocale)) return false;
  try {
    if (profileLocale === active) {
      sessionStorage.removeItem(FOLLOWED);
      return false;
    }
    if (sessionStorage.getItem(FOLLOWED) === profileLocale) return false;
    sessionStorage.setItem(FOLLOWED, profileLocale);
  } catch {
    return false;
  }
  rememberLocale(profileLocale);
  return true;
}

export function LocaleSync({ profileLocale }: { profileLocale: string }) {
  const active = useLocale();
  useEffect(() => {
    if (followProfile(profileLocale, active)) window.location.reload();
  }, [profileLocale, active]);
  return null;
}
