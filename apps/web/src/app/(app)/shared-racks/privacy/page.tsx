import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PRIVACY_NOTICE_SECTIONS } from "@/features/shared-racks/privacy-notice";
import { getPageContext } from "@/server/context";
import { getSharedRacksAccess } from "@/server/env";
import { PageHeader } from "@/ui/page-header";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("sharedRacks.privacy.page"))("title") };
}

/**
 * The full privacy notice for shared racks (ADR-010 §15, SHARED-RACKS-PRIVACY.md): information, not consent. Only for
 * people the pilot is open to; for anyone else the page does not exist, like every other part of shared racks.
 */
export default async function SharedRacksPrivacyPage() {
  const ctx = await getPageContext();
  if (!ctx) return null; // the (app) layout has already redirected signed-out visitors
  if (!getSharedRacksAccess(ctx.userId).open) notFound();
  const t = await getTranslations("sharedRacks.privacy.page");
  return (
    <div className="mx-auto max-w-2xl px-4 pb-24" data-testid="shared-racks-privacy-page">
      <PageHeader title={t("title")} subtitle={t("intro")} />
      {PRIVACY_NOTICE_SECTIONS.map(({ title, paragraphs }) => (
        <section key={title} className="border-t border-hairline py-6">
          <h2 className="font-serif text-title text-ink">{t(title)}</h2>
          <div className="mt-3 flex flex-col gap-2 text-body text-ink-2">
            {paragraphs.map((key) => (
              <p key={key}>{t(key)}</p>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
