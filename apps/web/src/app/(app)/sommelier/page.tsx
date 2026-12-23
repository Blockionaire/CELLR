import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SommelierScreen } from "@/features/sommelier/sommelier-screen";
import { getPageContext } from "@/server/context";
import { getPageMe } from "@/server/me";
import { getFeatures } from "@/server/env";
import { servicesFor } from "@/server/services";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("sommelier"))("title") };
}

export default async function SommelierPage() {
  const ctx = await getPageContext();
  if (!ctx) return null; // the (app) layout has already redirected signed-out visitors
  const services = servicesFor(ctx);
  // The kept conversation comes along, so it is on screen at once; if it cannot be read here, the screen asks.
  // Who is signed in comes along too (read once per render with the layout): the consent card shows at once.
  const [home, conversation, me] = await Promise.all([
    services.cellar.home().catch(() => null),
    services.sommelierChat.current().catch(() => undefined),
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
      ]}
    >
      <SommelierScreen
        hasBottles={(home?.bottleCount ?? 0) > 0}
        conversation={conversation}
        // Sommelier Interactive UX: off unless the deployment names the switch.
        interactive={getFeatures().sommelier_interactive}
        me={me ?? undefined}
      />
    </ClientMessages>
  );
}
