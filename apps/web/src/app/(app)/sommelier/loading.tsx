"use client";

import { usePathname } from "next/navigation";
import LoadingCheck from "./purchase-check/loading";
import { SommelierLoading } from "./sommelier-loading";

/**
 * Coming from another part of the app, Next shows the loading state of the first segment that is new, which is this
 * one, also when the page asked for lies deeper. So this file looks at the address and shows the shape of the page
 * that is coming; arriving from inside the segment, or on a first load, the deeper page's own file is used.
 * (Route groups would say the same with folders; they would move page files that other open work edits.)
 */
export default function LoadingSommelierSegment() {
  const rest = usePathname().replace(/^\/sommelier\/?/, "");
  if (rest === "") return <SommelierLoading />;

  return <LoadingCheck />;
}
