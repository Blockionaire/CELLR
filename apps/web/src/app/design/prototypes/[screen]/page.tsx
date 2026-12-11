import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { CellarPrototype } from "@/features/design/prototypes/cellar";
import { HomePrototype } from "@/features/design/prototypes/home";
import { InsightsPrototype } from "@/features/design/prototypes/insights";
import { NOTES, SCREENS, type ScreenKey } from "@/features/design/prototypes/notes";
import { ScanPrototype } from "@/features/design/prototypes/scan";
import { isDesignGalleryEnabled } from "@/server/env";
import { SommelierPrototype } from "@/features/design/prototypes/sommelier";
import { WinePrototype } from "@/features/design/prototypes/wine";

type Props = {
  params: Promise<{ screen: string }>;
  searchParams: Promise<{ w?: string | string[] }>;
};

const isScreen = (value: string): value is ScreenKey => SCREENS.some((s) => s.key === value);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { screen } = await params;
  return { title: isScreen(screen) ? NOTES[screen].title : "Prototype" };
}

export default async function PrototypeScreenPage({ params, searchParams }: Props) {
  // closed in the layout as well: a page never relies on its layout alone to stay out of production
  if (!isDesignGalleryEnabled()) notFound();
  const { screen } = await params;
  if (!isScreen(screen)) notFound();

  const { w } = await searchParams;
  const asked = Array.isArray(w) ? w[0] : w;
  // the wine page looks the id up in the prototype cellar (a scanned bottle lives only there) and falls back itself

  const screens: Record<ScreenKey, ReactNode> = {
    home: <HomePrototype />,
    cellar: <CellarPrototype />,
    wine: <WinePrototype key={asked ?? "first"} id={asked} />,
    sommelier: <SommelierPrototype />,
    insights: <InsightsPrototype />,
    scan: <ScanPrototype />,
  };
  return screens[screen];
}
