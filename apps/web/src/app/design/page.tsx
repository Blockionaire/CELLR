import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Gallery } from "@/features/design/gallery";
import { isDesignGalleryEnabled } from "@/server/env";
import { readThemeCookie, THEME_COOKIE } from "@/ui/theme-cookie";

/** Never for search engines; and where the page is closed its answer does not carry the page's name either. */
export function generateMetadata(): Metadata {
  const robots = { index: false, follow: false };
  return isDesignGalleryEnabled() ? { title: "Design system", robots } : { robots };
}

export default async function DesignPage() {
  if (!isDesignGalleryEnabled()) notFound();
  const theme = readThemeCookie((await cookies()).get(THEME_COOKIE)?.value) ?? "system";
  return <Gallery initialTheme={theme} />;
}
