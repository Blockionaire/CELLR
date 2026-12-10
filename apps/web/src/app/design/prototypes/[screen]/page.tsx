import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CellarPrototype } from "@/features/design/prototypes/cellar";
import { HomePrototype } from "@/features/design/prototypes/home";
import { InsightsPrototype } from "@/features/design/prototypes/insights";
import { BulkPrototype } from "@/features/design/prototypes/d/bulk";
import { CellarPrototype1d } from "@/features/design/prototypes/d/cellar";
import { HomePrototypeA, HomePrototypeB } from "@/features/design/prototypes/d/home";
import { InsightsPrototype1d } from "@/features/design/prototypes/d/insights";
import { RacksPrototype } from "@/features/design/prototypes/d/racks";
import { ScanPrototypeA, ScanPrototypeB } from "@/features/design/prototypes/d/scan";
import { SommelierPrototype1d } from "@/features/design/prototypes/d/sommelier";
import { WinePrototype1d } from "@/features/design/prototypes/d/wine";
import { isScreen, variantOf, type Screen } from "@/features/design/prototypes/variants";
import { ScanPrototype } from "@/features/design/prototypes/scan";
import { isPrototypeGalleryEnabled } from "@/server/env";
import { SommelierPrototype } from "@/features/design/prototypes/sommelier";
import { WinePrototype } from "@/features/design/prototypes/wine";

type Props = {
  params: Promise<{ screen: string }>;
  searchParams: Promise<{ w?: string | string[]; v?: string | string[] }>;
};

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  // closed: the answer names nothing of what is here
  if (!isPrototypeGalleryEnabled()) return { robots: { index: false, follow: false } };
  const { screen } = await params;
  const { v } = await searchParams;
  return { title: isScreen(screen) ? variantOf(screen, one(v)).notes.title : "Prototype" };
}

export default async function PrototypeScreenPage({ params, searchParams }: Props) {
  // closed in the layout as well: a page never relies on its layout alone to stay out of production
  if (!isPrototypeGalleryEnabled()) notFound();
  const { screen } = await params;
  if (!isScreen(screen)) notFound();

  const { w, v } = await searchParams;
  const asked = one(w);
  const variant = variantOf(screen, one(v)).key;
  // the wine page looks the id up in the prototype cellar (a scanned bottle lives only there) and falls back itself

  // Each screen's variants (features/design/prototypes/variants.ts); "1c" is the Phase 1c prototype, kept to compare.
  const screens: Record<Screen, () => ReactNode> = {
    home: () =>
      variant === "1c" ? (
        <HomePrototype />
      ) : variant === "b" ? (
        <HomePrototypeB />
      ) : (
        <HomePrototypeA />
      ),
    cellar: () =>
      variant === "1c" ? (
        <CellarPrototype />
      ) : (
        <CellarPrototype1d variant={variant === "b" ? "b" : "a"} />
      ),
    racks: () => <RacksPrototype style={variant === "a" || variant === "b" ? variant : "c"} />,
    wine: () =>
      variant === "1c" ? (
        <WinePrototype key={asked ?? "first"} id={asked} />
      ) : (
        <WinePrototype1d
          key={`${asked ?? "first"}-${variant}`}
          id={asked}
          nav={variant === "b" ? "tabs" : "anchors"}
        />
      ),
    sommelier: () => (variant === "1c" ? <SommelierPrototype /> : <SommelierPrototype1d />),
    insights: () => (variant === "1c" ? <InsightsPrototype /> : <InsightsPrototype1d />),
    scan: () =>
      variant === "1c" ? (
        <ScanPrototype />
      ) : variant === "b" ? (
        <ScanPrototypeB />
      ) : (
        <ScanPrototypeA />
      ),
    bulk: () => <BulkPrototype />,
  };
  return screens[screen]();
}
