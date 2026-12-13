"use client";

import { usePathname } from "next/navigation";
import LoadingAdd from "./add/loading";
import LoadingBuilder from "./builder/loading";
import LoadingHistory from "./history/loading";
import LoadingWine from "./[vintageId]/loading";
import { CellarLoading } from "./cellar-loading";

/**
 * Coming from another part of the app, Next shows the loading state of the first segment that is new, which is this
 * one, also when the page asked for lies deeper. So this file looks at the address and shows the shape of the page
 * that is coming; arriving from inside the segment, or on a first load, the deeper page's own file is used.
 * (Route groups would say the same with folders; they would move page files that other open work edits.)
 */
export default function LoadingCellarSegment() {
  const rest = usePathname().replace(/^\/cellar\/?/, "");
  if (rest === "") return <CellarLoading />;
  if (rest === "history") return <LoadingHistory />;
  if (rest === "add") return <LoadingAdd />;
  if (rest.startsWith("builder")) return <LoadingBuilder />;
  return <LoadingWine />;
}
