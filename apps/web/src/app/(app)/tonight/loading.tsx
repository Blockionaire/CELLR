import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { ChatSkeleton } from "@/ui/skeletons";

export default function LoadingRoute() {
  const t = useTranslations("tonight");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <div className="mx-auto w-full max-w-2xl">
      <PageHeader title={t("title")} />
      <ChatSkeleton label={label} />
    </div>
  );
}
