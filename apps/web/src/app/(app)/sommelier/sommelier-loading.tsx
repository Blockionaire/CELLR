import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { ChatSkeleton } from "@/ui/skeletons";

export function SommelierLoading() {
  const t = useTranslations("sommelier");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <ChatSkeleton label={label} />
    </div>
  );
}
