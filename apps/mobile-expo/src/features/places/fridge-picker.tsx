import {
  FRIDGE_BRANDS,
  fridgeLayout,
  fridgeName,
  searchFridgeModels,
  type FridgeBrand,
  type FridgeModel,
} from "@cellr/domain";
import { useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useLocaleChoice } from "../../i18n/provider";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Chip, ChipGroup } from "../../ui/chip";
import { Choice, ChoiceGroup } from "../../ui/choice";
import { Field } from "../../ui/field";
import { Text } from "../../ui/text";
import { fridgeNotes } from "./copy";
import { useText } from "./hooks";
import type { PlaceDesign } from "./place-design";

/**
 * THE WINE FRIDGE OF THE LIST (packages/domain: fridge-models.ts), in the form of a new place: its brand and model
 * fill in the shelves, spots and zones, and the form under it goes on as before. Nothing is asked of the server: the
 * list is in the app. The models show once a brand is chosen or something is typed, so the form stays short.
 *
 * After a choice it says what was filled in and what to check: the count is for Bordeaux bottles, which shelves hold
 * fewer in the real fridge, and when the maker's own information was read. Brand names are plain text, no more.
 */
export function FridgePicker({
  design,
  fridge,
  locked,
  onPick,
}: {
  design: PlaceDesign;
  /** The model the design was filled in from. */
  fridge: FridgeModel | null;
  locked: boolean;
  onPick: (id: string) => void;
}) {
  const t = useText();
  const { locale } = useLocaleChoice();
  const [open, setOpen] = useState(false);
  const [brand, setBrand] = useState<FridgeBrand | null>(null);
  const [query, setQuery] = useState("");
  const asked = brand !== null || query.trim() !== "";
  const found = asked ? searchFridgeModels(query, brand) : [];

  if (!open)
    return (
      <Card padding="sm" variant="tile">
        <Text weight="semibold">
          {fridge ? fridgeName(fridge) : t("mobile.places.fridge.title")}
        </Text>
        {fridge ? (
          fridgeNotes(t, fridge, design, locale).map((note) => (
            <Text key={note} tone="ink2" variant="small">
              {note}
            </Text>
          ))
        ) : (
          <Text tone="ink2" variant="small">
            {t("mobile.places.fridge.intro")}
          </Text>
        )}
        <Button
          disabled={locked}
          kind={fridge ? "quiet" : "secondary"}
          label={t(fridge ? "mobile.places.fridge.another" : "mobile.places.fridge.choose")}
          onPress={() => setOpen(true)}
        />
      </Card>
    );

  return (
    <Card padding="sm" variant="tile">
      <Text weight="semibold">{t("mobile.places.fridge.title")}</Text>
      <ChipGroup title={t("mobile.places.fridge.brand")}>
        {FRIDGE_BRANDS.map((name) => (
          <Chip
            disabled={locked}
            key={name}
            label={name}
            onPress={() => setBrand(brand === name ? null : name)}
            selected={brand === name}
          />
        ))}
      </ChipGroup>
      <Field
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        clearButtonMode="while-editing"
        disabled={locked}
        hint={t("mobile.places.fridge.searchHint")}
        label={t("mobile.places.fridge.search")}
        maxLength={60}
        onChange={setQuery}
        returnKeyType="search"
        value={query}
      />
      {asked ? (
        <Text accessibilityLiveRegion="polite" tone="ink2" variant="small">
          {t("mobile.places.fridge.found", { count: found.length })}
        </Text>
      ) : null}
      {found.length > 0 ? (
        <ChoiceGroup label={t("mobile.places.fridge.models")}>
          {found.map((model) => (
            <Choice
              detail={t("mobile.places.fridge.detail", {
                bottles: model.bottles,
                zones: fridgeLayout(model).zones.length,
              })}
              disabled={locked}
              key={model.id}
              label={fridgeName(model)}
              onPress={() => {
                onPick(model.id);
                setOpen(false);
              }}
              selected={fridge?.id === model.id}
            />
          ))}
        </ChoiceGroup>
      ) : null}
      <Text tone="ink3" variant="caption">
        {t("mobile.places.fridge.noTies")}
      </Text>
      <Button
        kind="quiet"
        label={t("mobile.places.fridge.notListed")}
        onPress={() => {
          setOpen(false);
          AccessibilityInfo.announceForAccessibility(t("mobile.places.fridge.byHand"));
        }}
      />
    </Card>
  );
}
