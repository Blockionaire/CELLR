import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { CardStackSkeleton } from "@/ui/skeletons";

export function FriendsLoading() {
  const t = useTranslations("friends");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <CardStackSkeleton
        label={label}
        className="mx-auto max-w-xl"
        heights={["h-80", "h-40", "h-32"]}
      />
    </>
  );
}
