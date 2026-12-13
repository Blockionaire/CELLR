"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, buttonStyles } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";

/**
 * Something failed on a page inside the app. The shell and its navigation stay; the page offers to try again, and
 * a way to Home for when trying again keeps failing. Never a stack trace or an error code.
 * (Until Redesign 2.0 phase 2b this was the page for outside the app: a whole screen high inside a frame that
 * already has its own margins, so it scrolled, and with one way forward only.)
 */
export default function AppError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errorPage");
  const home = useTranslations("notFound")("home");
  return (
    <div className="grid min-h-[70dvh] place-items-center">
      <EmptyState
        title={t("title")}
        body={t("body")}
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <Button size="lg" onClick={reset}>
              {t("retry")}
            </Button>
            <Link href="/" className={buttonStyles({ variant: "secondary", size: "lg" })}>
              {home}
            </Link>
          </div>
        }
      />
    </div>
  );
}
