import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";
import { nextOnboardingStep } from "@cellr/domain";
import { OnboardingFlow } from "@/features/account/onboarding-flow";
import { getPageMe } from "@/server/me";
import { ClientMessages } from "@/i18n/client-messages-provider";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("onboarding"))("pageTitle") };
}

export default async function OnboardingPage() {
  const me = await getPageMe();
  if (!me) redirect("/sign-in");
  if (nextOnboardingStep(me) === "done") redirect("/");
  return (
    <ClientMessages
      namespaces={[
        "errors",
        "onboarding",
        // the way out for someone who is not 18 (features/account/onboarding-flow.tsx)
        "profile.signOut",
        // the link to delete the account, and its sheet (features/account/delete-account-sheet.tsx)
        "profile.deleteAccount",
        "profile.deleteAccountTitle",
        "profile.deleteAccountBody",
        "profile.deleteAccountConfirmLabel",
        "profile.deleteAccountConfirm",
      ]}
    >
      <OnboardingFlow initialMe={me} />
    </ClientMessages>
  );
}
