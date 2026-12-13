import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { Skeleton } from "@/ui/skeleton";
import { StatsSkeleton } from "@/ui/skeletons";

export default function LoadingRoute() {
  const t = useTranslations("ratings");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        // where the way to the taste profile will stand, so the sentence beside it breaks where it will break
        actions={<Skeleton className="h-9 w-32 rounded-full" />}
      />
      <StatsSkeleton label={label} tiles={1} />
    </>
  );
}
