import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { PrototypeShell } from "@/features/design/prototypes/shell";
import { ProtoStoreProvider } from "@/features/design/prototypes/store";
import { isPrototypeGalleryEnabled } from "@/server/env";
import { readThemeCookie, THEME_COOKIE } from "@/ui/theme-cookie";
import "@/features/design/prototypes/prototypes.css";

/**
 * The screen prototypes of Redesign 2.0. Open in local development and on a Vercel preview deployment that asked for
 * them (DESIGN_GALLERY=1); closed on a production deployment whatever is set there (`isPrototypeGalleryEnabled`). Everything under here runs on made-up wines held in memory: no account,
 * no database, no AI call. The store sits in the layout so that what a reviewer does on one screen (open a bottle,
 * add a scan) shows on the next.
 */
export const metadata: Metadata = {
  title: { default: "Prototypes", template: "%s · prototype" },
  robots: { index: false, follow: false },
};

export default async function PrototypesLayout({ children }: { children: ReactNode }) {
  if (!isPrototypeGalleryEnabled()) notFound();
  const theme = readThemeCookie((await cookies()).get(THEME_COOKIE)?.value) ?? "system";
  return (
    <ProtoStoreProvider>
      <PrototypeShell initialTheme={theme}>{children}</PrototypeShell>
    </ProtoStoreProvider>
  );
}
