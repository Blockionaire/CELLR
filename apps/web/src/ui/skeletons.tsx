import type { ReactNode } from "react";
import { cn } from "./cn";
import { Skeleton } from "./skeleton";

/**
 * Design System 2.0: loading states shaped like the screen that is coming, so the page does not jump when it
 * arrives. Today every route under (app) shows the same three grey bars. Each preset below matches one kind of
 * screen; a route's `loading.tsx` picks its own when the route moves to Redesign 2.0.
 *
 * The group is announced once ("Loading your cellar"); the bars themselves are hidden from screen readers.
 */
function Loading({
  label,
  className,
  children,
}: {
  label: string;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div role="status" aria-label={label} className={className}>
      {children}
    </div>
  );
}

interface PresetProps {
  /** What is loading, for a screen reader: "Loading your cellar". */
  label: string;
  className?: string;
}

/** A grid of wine cards: the cellar, a shelf. */
export function WineGridSkeleton({
  label,
  className,
  count = 4,
}: PresetProps & { count?: number }) {
  return (
    <Loading label={label} className={cn("grid grid-cols-2 gap-4 md:grid-cols-3", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[4/5] w-full rounded-card" />
          <Skeleton className="mt-3 h-3 w-1/3" />
          <Skeleton className="mt-2 h-5 w-4/5" />
          <Skeleton className="mt-2 h-4 w-3/5" />
        </div>
      ))}
    </Loading>
  );
}

/** Rows with a thumbnail: the cellar as a list, the wishlist, the history. */
export function WineListSkeleton({
  label,
  className,
  count = 5,
}: PresetProps & { count?: number }) {
  return (
    <Loading label={label} className={cn("flex flex-col gap-3", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <Skeleton className="size-14 shrink-0 rounded-tile" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-3 w-1/4" />
            <Skeleton className="mt-2 h-5 w-3/4" />
          </div>
          <Skeleton className="h-4 w-8" />
        </div>
      ))}
    </Loading>
  );
}

/** A wine's page: the bottle on its stage, the name, a row of facts. */
export function WineDetailSkeleton({ label, className }: PresetProps) {
  return (
    <Loading label={label} className={cn("flex flex-col items-center", className)}>
      <Skeleton className="h-72 w-28 rounded-tile" />
      <Skeleton className="mt-6 h-3 w-24" />
      <Skeleton className="mt-3 h-9 w-3/4" />
      <Skeleton className="mt-3 h-5 w-1/2" />
      <div className="mt-8 grid w-full grid-cols-2 gap-3">
        <Skeleton className="h-20 rounded-tile" />
        <Skeleton className="h-20 rounded-tile" />
      </div>
    </Loading>
  );
}

/** Figures and a chart: Insights, the taste profile. */
export function StatsSkeleton({ label, className }: PresetProps) {
  return (
    <Loading label={label} className={className}>
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-28 rounded-card" />
        <Skeleton className="h-28 rounded-card" />
      </div>
      <Skeleton className="mt-4 h-56 w-full rounded-card" />
    </Loading>
  );
}

/** A conversation: a question, an answer with a card in it. */
export function ChatSkeleton({ label, className }: PresetProps) {
  return (
    <Loading label={label} className={cn("flex flex-col gap-4", className)}>
      <Skeleton className="ml-auto h-10 w-3/5 rounded-card" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="mt-2 h-24 w-full rounded-card" />
      </div>
    </Loading>
  );
}
