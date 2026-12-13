import { useTranslations } from "next-intl";
import { PageSkeleton } from "@/ui/skeletons";

/** The privacy notice of shared racks is a page of text, as About is: a title, a sentence, then the sections. */
export default function LoadingSharedRacksPrivacy() {
  return <PageSkeleton label={useTranslations("common")("loading")} />;
}
