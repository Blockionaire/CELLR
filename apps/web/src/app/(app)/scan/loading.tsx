import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { Skeleton } from "@/ui/skeleton";
import { Loading } from "@/ui/skeletons";

/** The scanner: its title, and the frame the camera will fill. */
export default function LoadingScan() {
  const t = useTranslations("scan");
  return (
    <>
      <PageHeader title={t("title")} />
      <Loading
        label={`${useTranslations("common")("loading")}: ${t("title")}`}
        className="mx-auto w-full max-w-xl"
      >
        <Skeleton className="h-[27rem] w-full rounded-card" />
      </Loading>
    </>
  );
}
