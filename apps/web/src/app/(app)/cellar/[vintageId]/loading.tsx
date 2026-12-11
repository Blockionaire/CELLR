import { useTranslations } from "next-intl";
import { Skeleton } from "@/ui/skeleton";
import { Loading } from "@/ui/skeletons";

/** A wine's page: the stage the bottle stands on, the producer, the name, the row of facts. */
export default function LoadingWine() {
  return (
    <Loading
      label={useTranslations("common")("loading")}
      className="mx-auto w-full max-w-3xl pt-3 lg:pt-10"
    >
      <Skeleton className="-mx-5 h-[21rem] rounded-none md:mx-0 md:h-[25rem] md:rounded-card" />
      <div className="flex flex-col items-center">
        <Skeleton className="mt-6 h-3 w-28 rounded-full" />
        <Skeleton className="mt-3 h-10 w-3/4 rounded-full" />
        <Skeleton className="mt-3 h-5 w-1/2 rounded-full" />
      </div>
      <Skeleton className="mt-6 h-20 w-full rounded-tile" />
      <Skeleton className="mt-6 h-40 w-full rounded-card" />
    </Loading>
  );
}
