import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { CardStackSkeleton } from "@/ui/skeletons";

export function ProfileLoading() {
  const t = useTranslations("profile");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <>
      <PageHeader title={t("title")} />
      <CardStackSkeleton label={label} className="mx-auto max-w-2xl" />
    </>
  );
}
