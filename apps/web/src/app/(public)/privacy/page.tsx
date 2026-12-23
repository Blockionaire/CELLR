import type { Metadata } from "next";
import { LegalPage, legalMetadata } from "@/features/legal/legal-page";
import { getLegalIdentity } from "@/server/env";

type Props = { searchParams: Promise<{ lang?: string }> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return legalMetadata("privacy", (await searchParams).lang, getLegalIdentity().draft);
}

/** Public: reachable signed out (lib/routes.ts), in Dutch and English. */
export default async function Page({ searchParams }: Props) {
  return <LegalPage doc="privacy" lang={(await searchParams).lang} who={getLegalIdentity()} />;
}
