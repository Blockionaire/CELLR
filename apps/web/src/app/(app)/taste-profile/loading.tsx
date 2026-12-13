import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { StatsSkeleton } from "@/ui/skeletons";

export default function LoadingRoute() {
  const t = useTranslations("taste");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <StatsSkeleton label={label} tiles={1} />
    </>
  );
}
