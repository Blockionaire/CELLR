import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { scanAccessUnknown, type ScanAccess } from "@cellr/domain";
import { originFromParams, spotFromParams } from "@/features/cellar/add-spot";
import { ScanScreen } from "@/features/scan/scan-screen";
import { getPageContext } from "@/server/context";
import { getFeatures, getScanGate } from "@/server/env";
import { getPageMe } from "@/server/me";
import { servicesFor } from "@/server/services";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("scan"))("title") };
}

type Props = {
  searchParams: Promise<{ place?: string; row?: string; col?: string; from?: string }>;
};

export default async function ScanPage({ searchParams }: Props) {
  const params = await searchParams;
  const [me, ctx] = await Promise.all([getPageMe(), getPageContext()]);
  const currency = me?.households.find((h) => h.id === me.activeHouseholdId)?.currency ?? "EUR";
  // Scanning from "add a bottle here" in a rack: the first bottle scanned goes on that spot.
  const initialSpot =
    ctx && params.place
      ? spotFromParams(params, await servicesFor(ctx).cellar.storage())
      : undefined;
  // What this household may do with the scanner (Scanner 2.0). The screen only shows it; the server decides again
  // when a batch is started. Not known (signed out mid-request, the answer failing): single scanning only.
  // While Bulk Scan is open to everyone (the default) nothing on the screen depends on the household's plan, so the
  // scanner does not wait for the database to open: the camera's first paint has no extra round trip in front of it.
  const access: ScanAccess = !ctx
    ? scanAccessUnknown("premium")
    : getScanGate().policy === "open" && me?.activeHouseholdId
      ? scanAccessUnknown("open")
      : await servicesFor(ctx)
          .scanSessions.access()
          .catch(() => scanAccessUnknown("premium"));
  return (
    <ClientMessages
      namespaces={[
        "addBottle",
        "bottleCheck",
        "bulkProfiles",
        "prices",
        "profile.catalog",
        "quickAdd",
        "scan",
        "scanAccess",
        "scanPhotoInvite",
        "wineSearch",
        "wishlist",
      ]}
    >
      <ScanScreen
        currency={currency}
        // whose batch this device keeps: another account or household on the same phone never sees it
        scope={`${me?.userId ?? "none"}:${me?.activeHouseholdId ?? "none"}`}
        access={access}
        initialSpot={initialSpot}
        // only with a spot that is one of this household's own: otherwise there is nothing to go back to
        origin={initialSpot ? originFromParams(params) : undefined}
        catalogSearch={getFeatures().wine_search}
        catalogRatings={getFeatures().catalog_ratings}
      />
    </ClientMessages>
  );
}
