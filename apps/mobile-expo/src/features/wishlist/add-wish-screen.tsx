import type { VintageDetail, WishlistItem } from "@cellr/domain";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { wineKey } from "../../api/keys";
import { useState } from "react";
import { View } from "react-native";
import type { WineChoice } from "../../scan/store";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Icon } from "../../ui/icon";
import { OfflineBanner } from "../../ui/offline-banner";
import { Screen } from "../../ui/screen";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useAnnounce } from "../../ui/announce";
import { useText } from "../account/hooks";
import { useAddScope, useMounted, type AddScope } from "../add/hooks";
import { startFromVintage } from "../add/start";
import { useWhichWine, WhichWine, type WhichStep } from "../add/which-wine";
import { useRefreshingWrite } from "../mine/hooks";
import { WriteFailed } from "../mine/read-screen";
import { EarlierWish } from "./earlier-wish";
import { WishFields } from "./wish-fields";
import { checkWish, createWishAdd, EMPTY_WISH, type WishAdded, type WishText } from "./writes";

/**
 * ADD A WISH, as the web's flow (apps/web/src/features/wishlist/add-wish-flow.tsx): which wine (the same first steps
 * as adding a bottle by hand), what is wanted of it, done, with "Add another". One attempt at a time; what a repeat
 * after a lost answer means is in writes.ts. A new wine is made when the wish is saved, not before.
 *
 * "Want again" on a wine's page opens it with `vintage`: that wine is chosen already, for any vintage, since the shop
 * may have another year by now. A page the phone no longer holds for this household starts with the choice of a wine.
 * The server refuses a second wish only for the same wine and vintage; a wish for another year may stand beside it.
 */
export function AddWishScreen() {
  const scope = useAddScope();
  if (!scope) return null;
  return <AddWish key={scope.key} scope={scope} />;
}

function AddWish({ scope }: { scope: AddScope }) {
  const t = useText();
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const which = useWhichWine(scope);
  const client = useQueryClient();
  const { vintage } = useLocalSearchParams<{ vintage?: string }>();
  const [wine, setWine] = useState<WineChoice | null>(() => {
    const detail =
      vintage && scope.householdId
        ? client.getQueryData<VintageDetail>(wineKey(scope.userId, scope.householdId, vintage))
        : undefined;
    const start = detail ? startFromVintage(detail).wine : null;
    return start && { kind: "existing", wine: start };
  });
  const [step, setStep] = useState<WhichStep | "details" | "done">(wine ? "details" : "choose");
  const [text, setText] = useState<WishText>(EMPTY_WISH);
  const [submitted, setSubmitted] = useState(false);
  const mounted = useMounted();
  const [add, setAdd] = useState(() => createWishAdd(scope.api, mounted));
  /** What is on the list for the wine and vintage of an earlier try, while other details are typed here. */
  const [earlier, setEarlier] = useState<{ wish: WishlistItem; exact: boolean } | null>(null);
  const save = useRefreshingWrite<WishAdded>(scope, ["wishlist"]);
  const pending = save.state.status === "pending";

  const title =
    step === "choose"
      ? t("wishlist.addTitle")
      : step === "new"
        ? t("addBottle.newTitle")
        : step === "details"
          ? t("wishlist.detailsTitle")
          : t("wishlist.savedTitle");
  const named = wine
    ? [wine.wine.producer, wine.wine.name, text.year].filter(Boolean).join(" ")
    : "";
  useAnnounce(step === "done" ? `${t("wishlist.savedTitle")} ${named}` : null);

  const submit = async () => {
    setSubmitted(true);
    const checked = checkWish(text);
    if (!checked.ok || !wine || save.busy()) return;
    setEarlier(null);
    const outcome = await save.run(add.send(wine, checked.values));
    if (outcome.status !== "done") return;
    if (outcome.result.kind === "added") return setStep("done");
    save.reset(); // what is typed here is not saved: it stays, for the person to decide
    setEarlier(outcome.result);
  };

  const another = () => {
    save.reset();
    setAdd(createWishAdd(scope.api, mounted));
    setEarlier(null);
    which.clear();
    setWine(null);
    setText(EMPTY_WISH);
    setSubmitted(false);
    setStep("choose");
  };

  return (
    <View style={[styles.fill, { backgroundColor: colors.canvas }]}>
      <OfflineBanner />
      <Screen edges={["bottom"]}>
        <Stack.Screen options={{ title }} />
        {step === "choose" || step === "new" ? (
          <WhichWine
            onStep={setStep}
            onWine={(chosen) => {
              setWine(chosen);
              setStep("details");
            }}
            step={step}
            t={t}
            which={which}
          />
        ) : null}
        {step === "details" && wine ? (
          <>
            <Card>
              <View accessible style={styles.wine}>
                <Eyebrow>{wine.wine.producer}</Eyebrow>
                <Text serif variant="title">
                  {wine.wine.name}
                </Text>
              </View>
            </Card>
            <WishFields
              currency={scope.household?.currency ?? "EUR"}
              disabled={pending}
              onChange={setText}
              submitted={submitted}
              t={t}
              text={text}
            />
            <WriteFailed
              note={add.open() ? t("mobile.mine.wishlist.checksFirst") : null}
              state={save.state}
              t={t}
            />
            {earlier ? (
              <EarlierWish earlier={earlier} onSee={() => router.dismissTo("/wishlist")} t={t} />
            ) : null}
            <Button
              needsConnection
              busy={pending}
              label={t("wishlist.save")}
              onPress={() => void submit()}
            />
            {pending ? null : (
              <Button kind="quiet" label={t("wishlist.back")} onPress={() => setStep("choose")} />
            )}
          </>
        ) : null}
        {step === "done" ? (
          <Card>
            <View accessible style={styles.done}>
              <Icon name="checkmark.circle.fill" size={30} />
              <Text style={styles.fill} variant="headline">
                {named}
              </Text>
            </View>
            <Button label={t("wishlist.addAnother")} onPress={another} />
            <Button
              kind="secondary"
              label={t("wishlist.seeWishlist")}
              onPress={() => router.dismissTo("/wishlist")}
            />
          </Card>
        ) : null}
      </Screen>
    </View>
  );
}

const useStyles = makeStyles(() => ({
  fill: { flex: 1 },
  wine: { gap: space.xxs },
  done: { flexDirection: "row", alignItems: "center", gap: space.md },
}));
