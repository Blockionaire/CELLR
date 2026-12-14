import { redirect } from "next/navigation";
import { nextOnboardingStep } from "@cellr/domain";
import { getPageMe } from "@/server/me";
import { SHARED_MESSAGES } from "@/i18n/client-messages";
import { ClientMessages } from "@/i18n/client-messages-provider";
import { LocaleSync } from "@/features/account/locale-sync";
import { AppShell } from "@/ui/app-shell/app-shell";

/** Second layer behind the proxy: signed in? has a household? Otherwise the right door. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getPageMe();
  if (!me) redirect("/sign-in");
  if (nextOnboardingStep(me) !== "done") redirect("/onboarding");
  return (
    <ClientMessages namespaces={SHARED_MESSAGES}>
      <AppShell>
        <LocaleSync profileLocale={me.locale} />
        {children}
      </AppShell>
    </ClientMessages>
  );
}
