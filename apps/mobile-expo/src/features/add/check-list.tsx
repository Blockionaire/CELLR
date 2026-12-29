import {
  toLookAt,
  type CheckLine,
  type CheckState,
  type DraftFields,
  type FieldCheck,
  type NotAMaker,
} from "@cellr/domain";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useLocale } from "use-intl";
import { useAnnounceSettled } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Icon, type IconProps } from "../../ui/icon";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { MIN_TOUCH, space } from "../../ui/tokens";
import type { Translate } from "./copy";
import { placeIssueText } from "./place-text";

/**
 * WHAT WAS CHECKED OF A BOTTLE before it is added (the domain's check-list.ts and field-checks.ts), and what to look at
 * in one field, with one tap to put it right. Nothing here waits, asks the server or stops a save: the checks are done
 * with what is in the form now, also without a connection, and everything but an impossible vintage can be left as it is.
 */

const MAKER = { grape: "makerGrape", place: "makerPlace", type: "makerType" } as const;

/** "“Riesling” is a grape. Who made the wine?" */
export const makerText = (value: string, what: NotAMaker, t: Translate): string =>
  t(`addBottle.fieldCheck.${MAKER[what]}`, { name: value });

/** A field's check in words. */
export function fieldCheckText(
  check: FieldCheck,
  fields: Pick<DraftFields, "type">,
  locale: string,
  t: Translate,
): string {
  const say = (key: string, values: Record<string, string | number>) =>
    t(`addBottle.fieldCheck.${key}`, values);
  switch (check.kind) {
    case "notAMaker":
      return makerText(check.value, check.what, t);
    case "place":
      return placeIssueText(check.issue, locale, t);
    case "type":
      return check.from === "appellation"
        ? say("typePlace", {
            name: check.because,
            type: t(`wineTypes.${fields.type ?? check.use}`).toLocaleLowerCase(locale),
          })
        : say("typeGrape", { name: check.because, count: check.because.split(", ").length });
    case "slip":
      return say("slip", { written: check.written, name: check.use });
    default:
      return say(check.kind === "future" ? "yearFuture" : "yearOld", { year: String(check.year) });
  }
}

/** What the one tap is called; null when only the person can put it right. */
export function fixText(check: FieldCheck, t: Translate): string | null {
  if (!check.fix) return null;
  switch (check.kind) {
    case "notAMaker":
      return t(
        `addBottle.fieldCheck.${"grapes" in check.fix ? "toGrapes" : "region" in check.fix ? "toRegion" : "takeOut"}`,
      );
    case "type":
      return t("addBottle.placeCheck.use", { value: t(`wineTypes.${check.use}`) });
    case "slip":
      return t("addBottle.placeCheck.use", { value: check.use });
    default:
      return null; // a place has its own buttons (PlaceCheck)
  }
}

/** Under a field: what to look at, and the one tap that puts it right. It may be left as it is. */
export function FieldCheckNote({
  check,
  fields,
  onChange,
  t,
  disabled = false,
}: {
  check: FieldCheck;
  fields: Pick<DraftFields, "type">;
  onChange: (patch: Partial<DraftFields>) => void;
  t: Translate;
  disabled?: boolean;
}) {
  const locale = useLocale();
  const fix = fixText(check, t);
  return (
    <>
      <Text variant="small">{fieldCheckText(check, fields, locale, t)}</Text>
      {fix ? (
        <Button
          disabled={disabled}
          kind="secondary"
          label={fix}
          onPress={() => onChange(check.fix!)}
        />
      ) : null}
    </>
  );
}

const LOOK: Record<CheckState, Pick<IconProps, "name" | "color">> = {
  ok: { name: "checkmark.circle.fill", color: "accentFg" },
  check: { name: "exclamationmark.circle", color: "ink" },
  unknown: { name: "minus.circle", color: "ink3" },
  impossible: { name: "xmark.octagon", color: "danger" },
};

/** A line of the list in words. */
export function lineText(
  { says }: CheckLine,
  fields: Pick<DraftFields, "type"> | null,
  locale: string,
  t: Translate,
): string {
  if ("check" in says) return fieldCheckText(says.check, fields ?? { type: null }, locale, t);
  if ("unknownGrapes" in says)
    return t("addBottle.grapesUnknown", {
      names: says.unknownGrapes.join(", "),
      count: says.unknownGrapes.length,
    });
  return says.text === "yearHard"
    ? t("addBottle.fieldCheck.yearHard", says.values)
    : t(`addBottle.checkList.${says.text}`, says.values);
}

/**
 * The list: how many things to look at, and each check with its outcome. A line that asks for a look leads to its field
 * (`onGo`). VoiceOver reads the outcome with each line, and hears the count when it changes.
 */
export function CheckList({
  lines,
  fields,
  onGo,
  onFix,
  onSeen,
  t,
  disabled = false,
  wineDisabled = disabled,
}: {
  lines: readonly CheckLine[];
  fields: Pick<DraftFields, "type"> | null;
  onGo: (field: NonNullable<CheckLine["field"]>) => void;
  /**
   * On the same page as the fields: the kind is a row of chips and no field to bring the keyboard up on, so its line
   * leads nowhere and is put right here.
   */
  onFix?: (patch: Partial<DraftFields>) => void;
  /** The person looked at a label that was hard to read: that line has no field of its own to lead to. */
  onSeen?: () => void;
  t: Translate;
  disabled?: boolean;
  /** The wine can no longer be changed, the vintage can: like the fields, its lines lead nowhere and change nothing. */
  wineDisabled?: boolean;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const summary = t("addBottle.checkList.summary", { count: toLookAt(lines) });
  // not as it opens: the screen says then what it is about
  const [first] = useState(summary);
  useAnnounceSettled(summary === first ? null : summary, "check-list");
  return (
    <Card>
      <View accessible style={styles.head}>
        <Eyebrow accessibilityRole="header">{t("addBottle.checkList.title")}</Eyebrow>
        <Text weight="medium">{summary}</Text>
      </View>
      <View style={styles.lines}>
        {lines.map((line) => {
          const text = lineText(line, fields, locale, t);
          const here = onFix !== undefined && line.field === "type";
          const locked = line.field === "year" ? disabled : wineDisabled;
          const field = line.state === "ok" || locked || here ? null : line.field;
          const check = here && "check" in line.says ? line.says.check : null;
          const fix = check && fixText(check, t);
          const words = (
            <>
              <Icon size={18} {...LOOK[line.state]} />
              <Text
                style={styles.text}
                tone={line.state === "unknown" ? "ink2" : "ink"}
                variant="small"
              >
                {text}
              </Text>
              {field ? <Icon color="ink3" name="chevron.right" size={12} /> : null}
            </>
          );
          const label = `${text}, ${t(`addBottle.checkList.state.${line.state}`)}`;
          return field ? (
            <Pressable
              accessibilityLabel={label}
              accessibilityRole="button"
              key={line.key}
              onPress={() => onGo(field)}
              style={({ pressed }) => [styles.line, styles.tap, pressed ? styles.pressed : null]}
            >
              {words}
            </Pressable>
          ) : (
            <View key={line.key}>
              <View accessibilityLabel={label} accessible style={styles.line}>
                {words}
              </View>
              {fix ? (
                <Button
                  disabled={wineDisabled}
                  kind="secondary"
                  label={fix}
                  onPress={() => onFix!(check!.fix!)}
                />
              ) : null}
              {line.key === "label" && line.state === "check" && onSeen ? (
                <Button
                  disabled={disabled}
                  kind="secondary"
                  label={t("addBottle.checkList.labelSeen")}
                  onPress={onSeen}
                />
              ) : null}
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  head: { gap: space.xxs },
  lines: { gap: space.xs },
  line: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingVertical: space.xxs },
  tap: { minHeight: MIN_TOUCH },
  pressed: { opacity: 0.8 },
  text: { flex: 1 },
}));
