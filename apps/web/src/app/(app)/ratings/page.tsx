import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { RatingsScreen } from "@/features/ratings/ratings-screen";
import { getPageContext } from "@/server/context";
import { servicesFor } from "@/server/services";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("ratings"))("title") };
}

/** My tasting journal: only the signed-in person's own tastings, in their active household. */
export default async function RatingsPage() {
  const ctx = await getPageContext();
  if (!ctx) redirect("/sign-in");
  const services = servicesFor(ctx);
  const [journal, taste] = await Promise.all([services.cellar.journal(), services.taste.profile()]);
  return (
    <ClientMessages namespaces={["ratings", "sharedRacks.inRack"]}>
      <RatingsScreen initial={journal} taste={taste} />
    </ClientMessages>
  );
}
