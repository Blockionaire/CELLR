"use client";

import { useEffect, type ReactNode } from "react";
import { isInstalledApp } from "@/lib/installed-app";
import { SIGN_IN_PATH } from "@/lib/routes";

/**
 * The CELLR app on a home screen opens "/" too, and somebody who opens their app wants to get in, not to read what it
 * is: signed out, it goes on to the sign-in page, as it always did. A browser tab never shows any of this. The server
 * cannot tell the two apart, so the launch screen (`children`) covers the page in the installed app until the
 * sign-in page is there.
 */
export function InstalledAppDoor({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (isInstalledApp()) window.location.replace(SIGN_IN_PATH);
  }, []);
  return <div className="hidden [@media(display-mode:standalone)]:block">{children}</div>;
}
