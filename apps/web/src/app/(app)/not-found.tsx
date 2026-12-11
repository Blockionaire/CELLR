import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonStyles } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";

/**
 * A page inside the app that is not there (a wine that was removed, a link that went stale). The same words as
 * the page for outside the app (app/not-found.tsx), sized for the shell it is shown in. Until Redesign 2.0 phase
 * 2b the page for outside the app was shown here: a whole screen high inside a frame that already has its own
 * margins and navigation, so the message sat low and the page scrolled.
 */
export default async function AppNotFound() {
  const t = await getTranslations("notFound");
  return (
    <div className="grid min-h-[70dvh] place-items-center">
      <EmptyState
        title={t("title")}
        body={t("body")}
        action={
          <Link href="/" className={buttonStyles({ size: "lg" })}>
            {t("home")}
          </Link>
        }
      />
    </div>
  );
}
