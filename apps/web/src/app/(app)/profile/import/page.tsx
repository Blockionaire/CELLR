import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ImportScreen } from "@/features/import/import-screen";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("import"))("title") };
}

export default function ImportPage() {
  return (
    <ClientMessages namespaces={["import"]}>
      <ImportScreen />
    </ClientMessages>
  );
}
