import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { AddBottleFlow } from "@/features/cellar/add-bottle-flow";
import { originFromParams, spotFromParams } from "@/features/cellar/add-spot";
import { getPageContext } from "@/server/context";
import { getFeatures } from "@/server/env";
import { getPageMe } from "@/server/me";
import { servicesFor } from "@/server/services";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("addBottle"))("eyebrow") };
}

type Props = {
  searchParams: Promise<{
    wine?: string;
    year?: string;
    nv?: string;
    wish?: string;
    /** An empty spot tapped in a rack: its place, shelf and position. */
    place?: string;
    from?: string;
    row?: string;
    col?: string;
    /** From a record's catalogue page (`catalog_ratings`): start the new-wine form with that record. */
    record?: string;
  }>;
};

export default async function AddBottlePage({ searchParams }: Props) {
  const params = await searchParams;
  const { wine: wineParam, year: yearParam, nv, wish } = params;
  const [me, ctx] = await Promise.all([getPageMe(), getPageContext()]);
  const currency = me?.households.find((h) => h.id === me.activeHouseholdId)?.currency ?? "EUR";

  // "Add more" from a wine's page arrives with the wine (and vintage) already chosen.
  const wineId = z.uuid().safeParse(wineParam);
  const initialWine =
    ctx && wineId.success
      ? (await servicesFor(ctx).cellar.wines()).find((w) => w.id === wineId.data)
      : undefined;
  const year = /^\d{4}$/.test(yearParam ?? "") ? Number(yearParam) : undefined;
  const initialYear = nv === "1" ? null : year;

  const wishId = z.uuid().safeParse(wish);

  // From an empty spot in a rack: that spot is chosen already (only one of this household's own places).
  const initialSpot =
    ctx && params.place
      ? spotFromParams(params, await servicesFor(ctx).cellar.storage())
      : undefined;

  const recordId = z.uuid().safeParse(params.record);
  const record =
    ctx && recordId.success && !initialWine && getFeatures().catalog_ratings
      ? await servicesFor(ctx)
          .ratings.record(recordId.data)
          .catch(() => null)
      : null;

  return (
    <ClientMessages
      namespaces={[
        "addBottle",
        "bottleCheck",
        "profile.catalog.addNote",
        "profile.catalog.scanNote",
        "profile.catalog.unknownNote",
        "quickAdd",
        "wineSearch",
        "wishlist",
      ]}
    >
      <AddBottleFlow
        currency={currency}
        initialWine={initialWine}
        initialYear={initialYear}
        wishId={wishId.success ? wishId.data : undefined}
        initialSpot={initialSpot}
        initialRecord={record ?? undefined}
        catalogRatings={getFeatures().catalog_ratings}
        // only with a spot that is one of this household's own: otherwise there is nothing to go back to
        origin={initialSpot ? originFromParams(params) : undefined}
        catalogSearch={getFeatures().wine_search}
      />
    </ClientMessages>
  );
}
