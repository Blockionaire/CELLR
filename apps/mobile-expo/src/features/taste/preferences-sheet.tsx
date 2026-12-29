import {
  scalesFor,
  tasteAnswers,
  WINE_FOCUS,
  type TastePreferences,
  type TasteProfileView,
  type TasteScale,
  type WineFocus,
} from "@cellr/domain";
import { useState } from "react";
import { View } from "react-native";
import { saveTastePreferences } from "../../api/taste";
import { Button } from "../../ui/button";
import { Chip, ChipGroup } from "../../ui/chip";
import { Choice, ChoiceGroup } from "../../ui/choice";
import { Sheet } from "../../ui/sheet";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import type { AccountScope } from "../account/hooks";
import { useRefreshingWrite } from "../mine/hooks";
import { WriteFailed } from "../mine/read-screen";
import type { Translate } from "../places/copy";
import { levelWord } from "./copy";

type Answers = Omit<TastePreferences, "onboarded">;
const NOTHING: Omit<Answers, "wineFocus"> = {
  body: null,
  tannin: null,
  sweetness: null,
  acidity: null,
};
const VALUES = [null, 1, 2, 3, 4, 5] as const;

/**
 * My own taste in a few taps, as the web's sheet: which wines I mostly drink, then where I like body, tannin,
 * sweetness and acidity. Every answer can stay unset. The first time one question at a time, with ways to skip (which
 * end the offer); later everything on one page. Every answer is sent at once, so a second try after a lost answer
 * says the same.
 */
export function PreferencesSheet({
  scope,
  current,
  onboarding,
  onClose,
  t,
}: {
  scope: AccountScope;
  current: TastePreferences;
  onboarding: boolean;
  onClose: () => void;
  t: Translate;
}) {
  const [step, setStep] = useState<"focus" | "scales">(onboarding ? "focus" : "scales");
  const [answers, setAnswers] = useState<Answers>({
    wineFocus: current.wineFocus,
    body: current.body,
    tannin: current.tannin,
    sweetness: current.sweetness,
    acidity: current.acidity,
  });
  const save = useRefreshingWrite<TasteProfileView>(scope, ["taste"]);
  const pending = save.state.status === "pending";
  const submit = async (given: Answers) => {
    if (save.busy()) return;
    const outcome = await save.run(() => saveTastePreferences(scope.api, tasteAnswers(given)));
    if (outcome.status === "done") onClose();
  };
  const setFocus = (wineFocus: WineFocus | null) => setAnswers((a) => ({ ...a, wineFocus }));

  const focus = (
    <ChoiceGroup label={t("taste.onboarding.focusQuestion")}>
      {WINE_FOCUS.map((value) => (
        <Choice
          disabled={pending}
          key={value}
          label={t(`taste.focus.${value}`)}
          onPress={() => {
            setFocus(value);
            if (onboarding) setStep("scales");
          }}
          selected={answers.wineFocus === value}
        />
      ))}
      {onboarding ? null : (
        <Choice
          disabled={pending}
          label={t("taste.gauge.mineUnsetShort")}
          onPress={() => setFocus(null)}
          selected={answers.wineFocus === null}
        />
      )}
    </ChoiceGroup>
  );

  return (
    <Sheet
      footer={
        step === "focus" ? (
          <>
            <Button
              disabled={pending}
              kind="secondary"
              label={t("taste.onboarding.skipQuestion")}
              onPress={() => setStep("scales")}
            />
            <Button
              needsConnection
              busy={pending}
              kind="quiet"
              label={t("taste.onboarding.skipAll")}
              onPress={() => void submit({ wineFocus: null, ...NOTHING })}
            />
          </>
        ) : (
          <>
            <Button
              needsConnection
              busy={pending}
              label={t("taste.save")}
              onPress={() => void submit(answers)}
            />
            {onboarding ? (
              <Button
                needsConnection
                disabled={pending}
                kind="quiet"
                label={t("taste.onboarding.skipRest")}
                onPress={() => void submit({ wineFocus: answers.wineFocus, ...NOTHING })}
              />
            ) : null}
          </>
        )
      }
      locked={pending}
      onClose={onClose}
      open
      title={onboarding ? t("taste.onboarding.title") : t("taste.edit.title")}
    >
      <WriteFailed state={save.state} t={t} />
      {step === "focus" || !onboarding ? focus : null}
      {step === "scales" ? (
        <>
          <Text tone="ink2" variant="small">
            {t("taste.onboarding.scalesIntro")}
          </Text>
          {scalesFor(answers.wineFocus).map((scale) => (
            <ScaleQuestion
              disabled={pending}
              key={scale}
              onChange={(value) => setAnswers((a) => ({ ...a, [scale]: value }))}
              scale={scale}
              t={t}
              value={answers[scale]}
            />
          ))}
        </>
      ) : null}
    </Sheet>
  );
}

/** One scale: not set, or 1 to 5, each said by VoiceOver with what it means. */
function ScaleQuestion({
  scale,
  value,
  onChange,
  disabled,
  t,
}: {
  scale: TasteScale;
  value: number | null;
  onChange: (value: number | null) => void;
  disabled: boolean;
  t: Translate;
}) {
  const styles = useStyles();
  return (
    <View style={styles.question}>
      <ChipGroup radio title={t(`taste.scales.${scale}.question`)}>
        {VALUES.map((v) => (
          <Chip
            accessibilityLabel={
              v === null ? t("taste.gauge.mineUnsetShort") : `${v}, ${levelWord(t, scale, v)}`
            }
            disabled={disabled}
            key={v ?? "unset"}
            label={v === null ? t("taste.unset") : String(v)}
            onPress={() => onChange(v)}
            role="radio"
            selected={value === v}
          />
        ))}
      </ChipGroup>
      <View style={styles.ends}>
        <Text style={styles.end} tone="ink3" variant="caption">
          {t(`taste.scales.${scale}.low`)}
        </Text>
        <Text style={styles.end} tone="ink2" variant="caption">
          {value === null ? "" : levelWord(t, scale, value)}
        </Text>
        <Text style={[styles.end, styles.last]} tone="ink3" variant="caption">
          {t(`taste.scales.${scale}.high`)}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  question: { gap: space.sm },
  ends: { flexDirection: "row", justifyContent: "space-between", gap: space.sm },
  end: { flexShrink: 1 },
  last: { textAlign: "right" },
}));
