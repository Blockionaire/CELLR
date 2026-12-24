import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/features/legal/legal-page";
import { getLegalIdentity, getPublicSite, getSignupTexts } from "@/server/env";

type Props = { searchParams: Promise<{ lang?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { lang } = await searchParams;
  return legalMetadata("support", lang, getLegalIdentity().draft, getPublicSite());
}

/** Public: reachable signed out (lib/routes.ts), in Dutch and English. */
export default async function Page({ searchParams }: Props) {
  return (
    <LegalPage
      doc="support"
      lang={(await searchParams).lang}
      who={getLegalIdentity()}
      signup={getSignupTexts()}
    />
  );
}
