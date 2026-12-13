import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { CellarScreen } from "@/features/cellar/cellar-screen";
import { CELLAR_VIEW_COOKIE, parseViewMode } from "@/features/cellar/view-mode";
import { SharedRacksGate } from "@/features/shared-racks/lazy";
import { getPageContext } from "@/server/context";
import {
  getBuilderAccess,
  getPlacementAccess,
  getSharedRacksAccess,
  isAdviceOpen,
  isSmartCellarRendererEnabled,
} from "@/server/env";
import { servicesFor } from "@/server/services";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("cellar"))("title") };
}

export default async function CellarPage() {
  const ctx = await getPageContext();
  if (!ctx) return null; // the (app) layout has already redirected signed-out visitors
  const [initial, store] = await Promise.all([servicesFor(ctx).cellar.inventory(), cookies()]);
  const view = parseViewMode(store.get(CELLAR_VIEW_COOKIE)?.value);
  // Whether the 3D view may use the new storage renderer: the server's decision, never the browser's.
  // Shared racks (ADR-010): the server's decision, for the screens deep inside that say where a bottle stands
  const sharedRacks = getSharedRacksAccess(ctx.userId).open;
  return (
    <ClientMessages
      namespaces={[
        "advice",
        "builder.entryEdit",
        "builder.entryNew",
        "cellar3d",
        "cellarFilters",
        "insightsEntry",
        "placement",
        "quickAdd",
        "sharedRacks",
        "showcase",
        "smart3d",
        "storageTemplates",
      ]}
    >
      <SharedRacksGate open={sharedRacks}>
        <CellarScreen
          initial={initial}
          initialView={view}
          smart3d={isSmartCellarRendererEnabled()}
          builder={getBuilderAccess().open}
          placement={{
            ...(({ open, canWrite }) => ({ open, canWrite }))(getPlacementAccess()),
            advice: isAdviceOpen(),
          }}
          sharedRacks={sharedRacks}
        />
      </SharedRacksGate>
    </ClientMessages>
  );
}
