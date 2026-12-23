import { OnboardingScreen } from "../../features/onboarding/onboarding-screen";

/**
 * Signed in, but no active household yet (the root layout's guard): the 18+ confirmation, a name and a household
 * (features/onboarding). Once `GET /me` names a household, the guard moves the person on to Home.
 */
export default OnboardingScreen;
