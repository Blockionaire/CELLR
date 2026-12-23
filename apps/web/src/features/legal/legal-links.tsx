import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { cn } from "@/ui/cn";
import { LEGAL_PATHS, type LegalDoc } from "./body";

/** Links to the privacy policy, terms and support page: under the sign-in form and on the profile. */
export async function LegalLinks({ className }: { className?: string }) {
  const t = await getTranslations("legal.links");
  return (
    <nav
      aria-label={t("label")}
      className={cn(
        "flex flex-wrap justify-center gap-x-5 gap-y-2 text-small text-ink-3",
        className,
      )}
    >
      {(Object.keys(LEGAL_PATHS) as LegalDoc[]).map((doc) => (
        <Link key={doc} href={LEGAL_PATHS[doc]} className="underline underline-offset-4">
          {t(doc)}
        </Link>
      ))}
    </nav>
  );
}
