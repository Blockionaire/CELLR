import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { StatsSkeleton } from "@/ui/skeletons";

export default function LoadingRoute() {
  const t = useTranslations("insightsPage");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <StatsSkeleton label={label} tiles={4} />
    </div>
  );
}
