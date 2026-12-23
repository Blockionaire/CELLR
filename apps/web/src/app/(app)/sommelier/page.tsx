import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SommelierScreen } from "@/features/sommelier/sommelier-screen";
import { getPageContext } from "@/server/context";
import { getFeatures } from "@/server/env";
import { getPageMe } from "@/server/me";
import { servicesFor } from "@/server/services";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("sommelier");
  // Sommelier Premium (switch `sommelier_conversations`): the assistant is called by its full name.
  return { title: getFeatures().sommelier_conversations ? t("premium.brand") : t("title") };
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
  const [home, conversation, list, open, me] = await Promise.all([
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
    // The start screen greets by name (the same read Home does).
    features.sommelier_conversations ? getPageMe().catch(() => null) : null,
  ]);
  const soon = home?.drinkSoon[0];
  return (
    // The start screen's greeting (Sommelier Premium) is Home's, which the shared layer already hands over.
    <ClientMessages namespaces={["reserved", "sommelier"]}>
      <SommelierScreen
        hasBottles={(home?.bottleCount ?? 0) > 0}
        conversation={conversation}
        // Sommelier Interactive UX: off unless the deployment names the switch.
        interactive={features.sommelier_interactive}
        history={
          features.sommelier_conversations
            ? {
                // The history is held per person and household on the device: what the page was drawn for.
                person: ctx.userId,
                household: me?.activeHouseholdId ?? list?.householdId ?? null,
                list,
                conversation: open,
                requested,
                name: me?.displayName ?? null,
                suggestion: soon
                  ? { producer: soon.producer, wineName: soon.wineName, year: soon.year }
                  : null,
              }
            : undefined
        }
      />
    </ClientMessages>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** The conversation the address names, when it is an id at all (anything else is no conversation). */
const conversationParam = (value: string | string[] | undefined) =>
  typeof value === "string" && UUID.test(value) ? value : undefined;
