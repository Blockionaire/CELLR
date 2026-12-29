import { AccessibilityInfo } from "react-native";
import { updateProfile } from "../../api/me";
import { language } from "../../device/language-file";
import { LOCALES, type Locale } from "../../i18n/locale";
import { useLocaleChoice } from "../../i18n/provider";
import { Button } from "../../ui/button";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { useReadOnly } from "../../ui/use-connection";
import { useAccountScope, useAccountWrite, useText, type AccountScope } from "./hooks";
import { Choice, ChoiceGroup } from "../../ui/choice";
import { WriteFailed } from "./parts";

/**
 * THE LANGUAGE: English or Dutch, as on the web. The app switches at once (`useLocaleChoice`, i18n/provider.tsx)
 * and the account keeps the choice (`PATCH /me { locale }`), so the web and everything the server writes follow. When
 * saving fails the app still speaks the chosen language, and the screen says the account did not get it and offers to
 * save it again (the same request; saving twice is harmless); it is also sent again by itself (i18n/language.ts).
 */
export function LanguageScreen() {
  const scope = useAccountScope();
  if (!scope) return null;
  return <Language key={scope.key} scope={scope} />;
}

function Language({ scope }: { scope: AccountScope }) {
  const t = useText();
  const { locale, setLocale } = useLocaleChoice();
  const write = useAccountWrite(scope);
  // the choice is kept with the account, for the website and the next phone too
  const offline = useReadOnly();

  async function save(next: Locale) {
    const result = await write.run(async () => {
      await setLocale(next);
      const me = await updateProfile(scope.api, { locale: next });
      await language.saved(me);
      return me;
    });
    if (result.status === "done") AccessibilityInfo.announceForAccessibility(t("common.saved"));
  }

  function choose(next: Locale) {
    if (write.busy) return;
    void save(next);
  }

  return (
    <Screen edges={[]}>
      <ChoiceGroup label={t("profile.languageLabel")}>
        {LOCALES.map((l) => (
          <Choice
            disabled={write.busy || offline}
            key={l}
            label={l === "nl" ? t("profile.languageDutch") : t("profile.languageEnglish")}
            onPress={() => choose(l)}
            selected={locale === l}
          />
        ))}
      </ChoiceGroup>
      <Text tone="ink2" variant="small">
        {offline ? t("mobile.shell.lookOnly") : t("mobile.profile.language.note")}
      </Text>
      {write.error ? (
        <>
          <WriteFailed error={write.error} note={t("mobile.profile.language.notSaved")} t={t} />
          <Button
            needsConnection
            busy={write.busy}
            kind="secondary"
            label={t("mobile.profile.tryAgain")}
            onPress={() => void save(locale)}
          />
        </>
      ) : null}
    </Screen>
  );
}
