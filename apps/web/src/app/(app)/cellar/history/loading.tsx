import Link from "next/link";
import { useTranslations } from "next-intl";
import { ChevronRightIcon } from "@/ui/icons";
import { WineListSkeleton } from "@/ui/skeletons";

/** The history: the same way back, title and sentence as the page (they are known), then rows where the bottles will be. */
export default function LoadingHistory() {
  const t = useTranslations("history");
  return (
    <div className="mx-auto w-full max-w-3xl pt-10 lg:pt-14">
      <Link
        href="/cellar"
        className="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-control px-2 text-small font-medium text-ink-2 hover:text-ink"
      >
        <ChevronRightIcon size={18} className="rotate-180" />
        {t("back")}
      </Link>
      <h1 className="mt-2 font-display text-display">{t("title")}</h1>
      <p className="mt-2 text-body text-ink-2">{t("subtitle")}</p>
      <WineListSkeleton
        label={`${useTranslations("common")("loading")}: ${t("title")}`}
        count={4}
        className="mt-10"
      />
    </div>
  );
}
