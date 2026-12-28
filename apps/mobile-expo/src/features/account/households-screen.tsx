import type { HouseholdSummary, Me } from "@cellr/domain";
import { useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import { setActiveHousehold } from "../../api/households";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { ListRow } from "../../ui/list-row";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useBatchWarning } from "./batch-warning";
import { afterSwitch } from "./cache";
import { useAccountScope, useAccountWrite, useText, type AccountScope } from "./hooks";
import type { LeavingBatch } from "./leaving-batch";
import { WriteFailed } from "./parts";

/**
 * YOUR HOUSEHOLDS, as the web's switcher: each one with my role and how many are in it, one tap to make another the
 * active one (`PUT /households/active`), and a way to start or join another. An unfinished Bulk Scan is warned about first
 * (batch-warning.ts). Switching drops every answer of the
 * other households and starts the tabs again (features/account/cache.ts, `afterSwitch`); this screen goes with the
 * Profile stack, which starts again on its first screen.
 */
export function HouseholdsScreen() {
  const scope = useAccountScope();
  if (!scope?.me.data) return null;
  return <Households key={scope.key} me={scope.me.data} scope={scope} />;
}

function Households({ scope, me }: { scope: AccountScope; me: Me }) {
  const t = useText();
  const router = useRouter();
  const styles = useStyles();
  const write = useAccountWrite(scope);
  const warn = useBatchWarning(scope, write.current);
  const [switching, setSwitching] = useState<string | null>(null);

  const ask = (household: HouseholdSummary) => {
    if (!write.busy) void warn(scope.householdId, (batch) => void switchTo(household, batch));
  };
  async function switchTo(household: HouseholdSummary, batch: LeavingBatch) {
    if (write.busy) return;
    setSwitching(household.id);
    await write.run(async () => {
      const { me: next } = await batch.switching(async () => ({
        me: await setActiveHousehold(scope.api, household.id),
      }));
      AccessibilityInfo.announceForAccessibility(
        t("mobile.profile.households.switched", { household: household.name }),
      );
      afterSwitch(write.client, scope.userId, next); // this screen goes away with the stack
      return next;
    });
  }

  return (
    <Screen edges={[]}>
      <Card>
        {me.households.map((h) => {
          const current = h.id === me.activeHouseholdId;
          const role = h.role === "owner" ? t("profile.roleOwner") : t("profile.roleMember");
          return (
            <View key={h.id} style={styles.row}>
              <View style={styles.grow}>
                <ListRow
                  onPress={() =>
                    router.push({ pathname: "/profile/household", params: { id: h.id } })
                  }
                  subtitle={`${role} · ${t("profile.memberCount", { count: h.memberCount })}`}
                  title={h.name}
                  {...(current ? { value: t("profile.current") } : {})}
                />
              </View>
              {current ? null : (
                <Button
                  needsConnection
                  accessibilityHint={t("mobile.profile.households.switchHint", {
                    household: h.name,
                  })}
                  busy={write.busy && switching === h.id}
                  disabled={write.busy}
                  kind="secondary"
                  label={t("profile.switch")}
                  onPress={() => ask(h)}
                />
              )}
            </View>
          );
        })}
      </Card>
      {write.error ? (
        <WriteFailed
          error={write.error}
          note={write.uncertain ? t("mobile.profile.sameAgain") : null}
          t={t}
        />
      ) : null}
      <Text tone="ink2" variant="small">
        {t("mobile.profile.households.switchNote")}
      </Text>
      <Button
        needsConnection
        icon="plus"
        kind="secondary"
        label={t("profile.addHousehold")}
        onPress={() => router.push("/profile/add-household")}
      />
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: "row", alignItems: "center", gap: space.sm, flexWrap: "wrap" },
  grow: { flex: 1, minWidth: 180 },
}));
