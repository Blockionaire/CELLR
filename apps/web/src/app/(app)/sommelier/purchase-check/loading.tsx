import { useTranslations } from "next-intl";
import { PageSkeleton } from "@/ui/skeletons";

export default function LoadingRoute() {
  return <PageSkeleton label={useTranslations("common")("loading")} />;
}
