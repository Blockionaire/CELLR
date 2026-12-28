import { priceCard } from "@cellr/domain";
import { useEffect, useSyncExternalStore } from "react";
import { View } from "react-native";
import { useLocale } from "use-intl";
import { useAnnounce } from "../../ui/announce";
import { Button } from "../../ui/button";
import { Section } from "../../ui/section";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useText, type AccountScope } from "../account/hooks";
import { AskConsent } from "../cellar/ai-ask";
import { priceLine } from "./copy";

/**
 * "MISSING PRICES", as on the web's Insights (apps/web/src/features/insights/missing-prices.tsx): how many wines in the
 * cellar have no price, and the button that looks them up one by one. Draws nothing where it is not offered, nor when
 * every wine has a price. The round itself lives outside this screen (price-rounds.ts).
 */
export function MissingPrices({ scope }: { scope: AccountScope }) {
  return scope.householdId === null ? null : <Card householdId={scope.householdId} scope={scope} />;
}

function Card({ scope, householdId }: { scope: AccountScope; householdId: string }) {
  const { runtime, userId } = scope;
  const t = useText();
  const locale = useLocale();
  const styles = useStyles();
  const rounds = runtime.priceRounds.of({ userId, householdId });
  const view = useSyncExternalStore(rounds.subscribe, rounds.getView);
  useEffect(() => void rounds.open(), [rounds]);

  const card = priceCard(view);
  const status = card ? priceLine(t, card.status, locale) : null;
  // How a round ended is said; not every wine of it.
  useAnnounce(view.round && !view.busy ? status : null);
  if (!card) return null;
  const { action } = card;
  const press = () => {
    if (action === "start") void rounds.start();
    else if (action === "goOn") void rounds.goOn();
    else if (action === "stop") rounds.stop();
    else void rounds.open();
  };
  return (
    <>
      <Section title={t("prices.title")} variant="card">
        <View style={styles.content}>
          <Text>{status}</Text>
          {card.notes.map((note) => (
            <Text key={note.key} tone="ink2" variant="small">
              {priceLine(t, note, locale)}
            </Text>
          ))}
          {action ? (
            <Button
              // stopping and reading the list again work without one
              needsConnection={action === "start" || action === "goOn"}
              kind="secondary"
              label={
                action === "start" ? t("prices.start", { count: card.next }) : t(`prices.${action}`)
              }
              onPress={press}
            />
          ) : null}
        </View>
      </Section>
      {card.consent ? (
        <AskConsent
          onAllowed={() => void rounds.goOn()}
          onDecline={() => rounds.stop()}
          runtime={runtime}
          userId={userId}
        />
      ) : null}
    </>
  );
}

const useStyles = makeStyles(() => ({
  content: { gap: space.md },
}));
