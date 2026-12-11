import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { Skeleton } from "@/ui/skeleton";
import { Loading } from "@/ui/skeletons";

export function CellarLoading() {
  const t = useTranslations("cellar");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <>
      <PageHeader title={t("title")} />
      <Loading label={label}>
        <Skeleton className="h-[4.25rem] w-full rounded-card" />
        <Skeleton className="mt-3 h-12 w-full rounded-full" />
        <Skeleton className="mt-5 h-11 w-full rounded-full" />
        <Skeleton className="mt-5 h-9 w-3/4 rounded-full" />
        <div className="mt-5 grid grid-cols-2 gap-x-3.5 gap-y-6 sm:grid-cols-3 sm:gap-x-5 lg:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 10 }, (_, i) => (
            <div key={i} className={i >= 4 ? "max-lg:hidden" : undefined}>
              <Skeleton className="aspect-[4/5] w-full rounded-[20px]" />
              <Skeleton className="mt-3 h-3 w-1/3" />
              <Skeleton className="mt-2 h-5 w-4/5" />
              <Skeleton className="mt-2 h-4 w-3/5" />
            </div>
          ))}
        </div>
      </Loading>
    </>
  );
}
