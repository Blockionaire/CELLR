import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { isDomainError } from "@cellr/domain";
import { VintageScreen } from "@/features/cellar/vintage-screen";
import { SharedRacksGate } from "@/features/shared-racks/lazy";
import { getPageContext } from "@/server/context";
import { getFeatures, getSharedRacksAccess } from "@/server/env";
import { getPageMe } from "@/server/me";
import { servicesFor } from "@/server/services";

type Props = {
  params: Promise<{ vintageId: string }>;
  searchParams: Promise<{ rate?: string; pick?: string; where?: string }>;
};

async function load(vintageId: string, rate?: string) {
  if (!z.uuid().safeParse(vintageId).success) notFound();
  const ctx = await getPageContext();
  if (!ctx) return null; // the (app) layout has already redirected signed-out visitors
  try {
    // A bottle to rate (from Home or the journal) is looked up on its own, even when it is older than the
    // opened bottles the page lists; anything but a bottle id is ignored.
    const asked = rate && z.uuid().safeParse(rate).success ? rate : undefined;
    return await servicesFor(ctx).cellar.vintage(vintageId, { rate: asked });
  } catch (error) {
    if (isDomainError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const detail = await load((await params).vintageId);
  return { title: detail ? `${detail.wine.producer} ${detail.wine.name}` : "Cellar" };
}

export default async function VintagePage({ params, searchParams }: Props) {
  const { vintageId } = await params;
  const { rate, pick, where } = await searchParams;
  const [detail, me, ctx] = await Promise.all([
    load(vintageId, rate),
    getPageMe(),
    getPageContext(), // (cached per request: the same session as `load`)
  ]);
  if (!detail || !ctx) return null;
  const currency = me?.households.find((h) => h.id === me.activeHouseholdId)?.currency ?? "EUR";
  return (
    // Shared racks (ADR-010): the server's decision for this signed-in person; closed, the screen is exactly as before
    <SharedRacksGate open={getSharedRacksAccess(ctx.userId).open}>
      <VintageScreen
        initial={detail}
        currency={currency}
        initialRate={rate}
        initialPick={pick === "1"}
        initialWhere={where === "1"}
        sourcesPanel={getFeatures().sources_panel}
        ratings={{
          external: getFeatures().catalog_ratings,
          community: getFeatures().community_reviews,
        }}
      />
    </SharedRacksGate>
  );
}
