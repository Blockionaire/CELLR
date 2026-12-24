import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import { getLocale } from "next-intl/server";
import { FrameMessages } from "@/i18n/client-messages-provider";
import { isLocale } from "@/i18n/config";
import { PAGE_LANGUAGE_HEADER } from "@/i18n/page-language";
import { RobotCheckProvider } from "@/features/auth/robot-check-on";
import { getEnvironmentLabel, getTurnstileSiteKey } from "@/server/env";
import { EnvironmentBadge } from "@/ui/environment-badge";
import { Providers } from "@/ui/providers";
import { readThemeCookie, THEME_COOKIE } from "@/ui/theme-cookie";
import { SPLASH_SCREENS } from "./splash-screens";
import "./root.css";

export const metadata: Metadata = {
  title: { default: "CELLR", template: "%s · CELLR" },
  description: "Your personal intelligent wine cellar.",
  applicationName: "CELLR",
  // iOS home-screen app. 'default' keeps the status bar legible in both themes (verify on a device).
  // The launch image per iPhone size: the same picture as the page's own launch screen (ui/boot-splash.tsx).
  appleWebApp: {
    capable: true,
    title: "CELLR",
    statusBarStyle: "default",
    startupImage: SPLASH_SCREENS,
  },
  formatDetection: { telephone: false },
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/icon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // use the whole screen; the shell pads for the notch and home indicator
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0e090b" },
    { media: "(prefers-color-scheme: light)", color: "#f6f1e9" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // a public page shown in the language it was asked for (?lang=) says so in <html>, for search engines and readers
  const asked = (await headers()).get(PAGE_LANGUAGE_HEADER);
  const locale = isLocale(asked) ? asked : await getLocale();
  const theme = readThemeCookie((await cookies()).get(THEME_COOKIE)?.value);

  return (
    <html lang={locale} data-theme={theme}>
      <body>
        {/* the translations of the frame only: the app and its pages add their own (i18n/client-messages.ts) */}
        <FrameMessages>
          <Providers>
            {/* whether a code can only be asked for after a robot check: off unless a site key is set */}
            <RobotCheckProvider on={getTurnstileSiteKey() !== null}>{children}</RobotCheckProvider>
          </Providers>
        </FrameMessages>
        {getEnvironmentLabel() === "staging" && <EnvironmentBadge />}
      </body>
    </html>
  );
}
