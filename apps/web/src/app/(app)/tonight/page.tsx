import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { TonightScreen } from "@/features/tonight/tonight-screen";
import { getPageContext } from "@/server/context";
import { getPageMe } from "@/server/me";
import { servicesFor } from "@/server/services";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("tonight"))("title") };
}

export default async function TonightPage({
  searchParams,
}: {
  searchParams: Promise<{ ask?: string | string[] }>;
}) {
  const { ask } = await searchParams;
  // Only a short, single question is taken from the address.
  const question = typeof ask === "string" ? ask.trim().slice(0, 200) || undefined : undefined;
  const ctx = await getPageContext();
  if (!ctx) return null; // the (app) layout has already redirected signed-out visitors
  // Not knowing whether there are bottles is an error page with a retry, not "your cellar is empty".
  const [home, me] = await Promise.all([
    servicesFor(ctx).cellar.home(),
    // read once per render with the layout; the consent card shows it without asking `/me` again
    getPageMe().catch(() => null),
  ]);
  return (
    <ClientMessages
      namespaces={[
        "aiConsent.sommelier",
        "purchaseCheck.entryBody",
        "purchaseCheck.entryTitle",
        "reserved",
        "sommelier",
        "tonight",
      ]}
    >
      <TonightScreen hasBottles={home.bottleCount > 0} ask={question} me={me ?? undefined} />
    </ClientMessages>
  );
}
