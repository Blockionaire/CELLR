import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SommelierScreen } from "@/features/sommelier/sommelier-screen";
import { getPageContext } from "@/server/context";
import { getFeatures } from "@/server/env";
import { servicesFor } from "@/server/services";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("sommelier"))("title") };
}

export default async function SommelierPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string | string[] }>;
}) {
  const ctx = await getPageContext();
  if (!ctx) return null; // the (app) layout has already redirected signed-out visitors
  const services = servicesFor(ctx);
  const features = getFeatures();
  // The switch `sommelier_conversations`: the history's first page comes along, and the conversation the address
  // names (`?c=`), so both are on screen at once. Neither asks the sommelier anything. What cannot be read here
  // (an id that is not the person's own included) the screen reads, and says, itself.
  const requested = features.sommelier_conversations
    ? conversationParam((await searchParams).c)
    : undefined;
  const [home, conversation, list, open] = await Promise.all([
    services.cellar.home().catch(() => null),
    // The kept conversation comes along, so it is on screen at once; if it cannot be read here, the screen asks.
    features.sommelier_conversations
      ? undefined
      : services.sommelierChat.current().catch(() => undefined),
    features.sommelier_conversations
      ? services.sommelierChat.conversations({}).catch(() => undefined)
      : undefined,
    requested
      ? services.sommelierChat.conversation(requested, {}).catch(() => undefined)
      : undefined,
  ]);
  return (
    <ClientMessages namespaces={["reserved", "sommelier"]}>
      <SommelierScreen
        hasBottles={(home?.bottleCount ?? 0) > 0}
        conversation={conversation}
        // Sommelier Interactive UX: off unless the deployment names the switch.
        interactive={features.sommelier_interactive}
        history={
          features.sommelier_conversations ? { list, conversation: open, requested } : undefined
        }
      />
    </ClientMessages>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** The conversation the address names, when it is an id at all (anything else is no conversation). */
const conversationParam = (value: string | string[] | undefined) =>
  typeof value === "string" && UUID.test(value) ? value : undefined;
