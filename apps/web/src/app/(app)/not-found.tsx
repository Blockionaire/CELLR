import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { buttonStyles } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";

/**
 * A page inside the app that is not there (a wine that was removed, a link that went stale). The same words as
 * the page for outside the app (app/not-found.tsx), but inside the shell: the navigation stays, so the way on is
 * not only the one button. Until Redesign 2.0 phase 2b the frame disappeared with the page.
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
