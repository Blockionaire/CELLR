import { DeleteAccountScreen } from "../../features/account/delete-account-screen";

/**
 * Deleting the account from onboarding (signed in, no active household): the same screen as in Profile. The
 * household screens are not open here, so a household that blocks it is named without a way to it.
 */
export default function OnboardingDeleteAccount() {
  return <DeleteAccountScreen sortOut={false} />;
}
