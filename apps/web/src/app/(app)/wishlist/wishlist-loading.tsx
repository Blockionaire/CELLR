import { useTranslations } from "next-intl";
import { PageHeader } from "@/ui/page-header";
import { Skeleton } from "@/ui/skeleton";
import { WineListSkeleton } from "@/ui/skeletons";

export function WishlistLoading() {
  const t = useTranslations("wishlist");
  const label = `${useTranslations("common")("loading")}: ${t("title")}`;
  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        // where "Add a wine" will stand, so the sentence beside it breaks where it will break
        actions={<Skeleton className="h-12 w-36 rounded-full" />}
      />
      <WineListSkeleton label={label} count={3} className="mx-auto max-w-2xl" />
    </>
  );
}
