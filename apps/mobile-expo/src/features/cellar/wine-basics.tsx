import {
  formatVintage,
  placeLine,
  type CellarItem,
  type CellarView,
  type RackView,
} from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { cellarKey, racksKey } from "../../api/keys";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { useOpenOnce } from "../../ui/open-once";
import { Notice } from "../../ui/states";
import { useCopyTooLarge } from "../../ui/use-connection";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useText } from "../places/hooks";
import { basicsOf } from "./basics";
import type { CellarContext } from "./hooks";
import type { PictureToken } from "./image-source";
import { PhasePill } from "./parts";
import { WinePicture } from "./picture";

/**
 * A WINE WHOSE PAGE IS NOT ON THIS PHONE, without a connection: not fetched yet (offline/filler.ts), so the saved copy only knows it from
 * the cellar's list and the places (offline/copy-format.ts). What those say is shown: its picture, who made it, how
 * many there are and where each lies, how ready it is; and first of all that the rest is not saved on this phone. Nothing here changes anything.
 */
export function useWineBasics(
  { userId, householdId }: Pick<CellarContext, "userId" | "householdId">,
  vintageId: string,
): { item: CellarItem; spots: ReturnType<typeof basicsOf>["spots"] } | null {
  const client = useQueryClient();
  const household = householdId ?? "none";
  const { item, spots } = basicsOf(
    client.getQueryData<CellarView>(cellarKey(userId, household)),
    client.getQueryData<RackView>(racksKey(userId, household)),
    vintageId,
  );
  return item ? { item, spots } : null;
}

/** How long a page that is saved may take to be read from the phone: longer than that, and it is not there. */
const READ_WITHIN_MS = 400;

/**
 * Whether what is known must be shown now: nothing can be changed (`readOnly`) and the page is still empty a moment later.
 * Never waits for the request to fail: over a connection that just went it can hang. What it then says: `emptyPage`.
 */
export function useLate(empty: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!empty) return;
    const timer = setTimeout(() => setLate(true), READ_WITHIN_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [empty]);
  return empty && late;
}

export function WineBasics({
  known: { item, spots },
  base,
  accessToken,
  missing,
  onRetry,
  retrying,
}: {
  known: NonNullable<ReturnType<typeof useWineBasics>>;
  base: string;
  accessToken: PictureToken | null;
  /** The page is not on this phone; false while it is still on its way: then it says nothing, and the button is busy. */
  missing: boolean;
  onRetry: () => void;
  retrying: boolean;
}) {
  const styles = useStyles();
  const locale = useLocale();
  const t = useText();
  const tCellar = useTranslations("cellar");
  const router = useRouter();
  const openOnce = useOpenOnce();
  // of a cellar that does not fit in a saved copy no page is saved later either
  const tooLarge = useCopyTooLarge();
  const from = placeLine(item.region, item.countryCode, locale);
  return (
    <View style={styles.page}>
      {missing ? (
        <Notice
          message={t(tooLarge ? "mobile.shell.copyTooLarge" : "mobile.shell.savedPartly")}
          tone="info"
        />
      ) : null}
      <WinePicture
        accessToken={accessToken}
        base={base}
        bottle={180}
        size="thumb"
        stage="wine"
        style={styles.picture}
        wine={item}
      />
      <View style={styles.words}>
        <Text accessibilityRole="header" serif variant="headline">
          {item.wineName} {formatVintage(item.year)}
        </Text>
        <Text>{item.producer}</Text>
        <Text tone="ink2" variant="small">
          {[t(`wineTypes.${item.type}`), from].filter(Boolean).join(" · ")}
        </Text>
        <PhasePill phase={item.drink.phase} />
      </View>
      <Card>
        <Text weight="medium">{tCellar("bottlesLabel", { count: item.count })}</Text>
        {spots.map((spot, i) => (
          <Text key={i} tone="ink2">
            {spot ? t("placement.where.spot", spot) : t("vintage.notPlaced")}
          </Text>
        ))}
        {spots.some((spot) => spot !== null) ? (
          <Button
            kind="secondary"
            label={t("vintage.whereShow")}
            onPress={() =>
              openOnce(() =>
                router.push({
                  pathname: "/where/[vintageId]",
                  params: { vintageId: item.vintageId },
                }),
              )
            }
          />
        ) : null}
      </Card>
      <Button
        busy={retrying || !missing}
        kind="secondary"
        label={t("offline.retry")}
        onPress={onRetry}
      />
    </View>
  );
}

const useStyles = makeStyles(() => ({
  page: { gap: space.lg },
  picture: { width: 200, height: 250, alignSelf: "center" },
  words: { gap: space.xs, alignItems: "flex-start" },
}));
