import { IntroScreen } from "../features/intro/intro-screen";
import { finishIntro } from "../features/intro/use-intro";

/** The introduction, once per installation and before sign-in. When it ends, the root layout's guard shows sign-in. */
export default function IntroRoute() {
  return <IntroScreen onDone={finishIntro} />;
}
