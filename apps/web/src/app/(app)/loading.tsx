import { useTranslations } from "next-intl";
import { Loading, TitleSkeleton } from "@/ui/skeletons";
import { Skeleton } from "@/ui/skeleton";

/**
 * Home while it is prepared on the server: the greeting, the "Tonight" hero and the line about the collection, in
 * the places they will take. Every other route under (app) has a loading state of its own shape beside its page
 * (Redesign 2.0 phase 2b); src/app/route-loading.test.ts fails when one is missing, so nothing falls back to this.
 */
export default function LoadingHome() {
  const t = useTranslations("common");
  return (
    <Loading label={t("loading")} className="pt-8 lg:pt-14">
      <TitleSkeleton className="h-[2.4rem]" />
      <Skeleton className="mt-5 h-60 w-full rounded-card lg:h-72" />
      <Skeleton className="mt-3 h-12 w-full rounded-full" />
      <Skeleton className="mt-6 h-[5.5rem] w-full rounded-card" />
    </Loading>
  );
}
