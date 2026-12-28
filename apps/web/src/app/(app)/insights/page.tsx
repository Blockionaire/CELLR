import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { MissingPrices } from "@/features/insights/missing-prices";
import { InsightsScreen } from "@/features/stats/insights-screen";
import { ClientMessages } from "@/i18n/client-messages-provider";
import { getPageContext } from "@/server/context";
import { getPageMe } from "@/server/me";
import { servicesFor } from "@/server/services";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("insightsPage"))("title") };
}

export default async function InsightsPage() {
  const me = await getPageMe();
  if (!me) redirect("/sign-in");
  const ctx = await getPageContext();
  if (!ctx) return null;
  const services = servicesFor(ctx);
  // The bottles with their drinking windows only feed the timeline: without them the page is still whole.
  const [stats, cellar] = await Promise.all([
    services.stats.overview(),
    services.cellar.inventory().then(
      (view) => view.items,
      () => [],
    ),
  ]);
  const scope = me.activeHouseholdId ? `${me.userId}:${me.activeHouseholdId}` : null;
  return (
    <InsightsScreen
      stats={stats}
      cellar={cellar}
      prices={
        scope ? (
          <ClientMessages namespaces={["prices"]}>
            <MissingPrices key={scope} scope={scope} />
          </ClientMessages>
        ) : null
      }
    />
  );
}
