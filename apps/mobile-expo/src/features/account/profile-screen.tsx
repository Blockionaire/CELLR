import Constants from "expo-constants";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Alert, RefreshControl, View } from "react-native";
import { APP_NAME } from "../../config/app-name";
import { useLocaleChoice } from "../../i18n/provider";
import { Button } from "../../ui/button";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { useAccountScope, useText, type AccountScope } from "./hooks";
import { legalUrl, versionLine, type LegalDoc } from "./model";
import { Section } from "../../ui/section";
import { LoadFailed } from "./parts";
import { useSignOut } from "./use-sign-out";

/**
 * PROFILE (WP8), after the web's Profile: who I am (name, e-mail), my household and the others, the language, the
 * rows to sign-in and security (WP1) and label reading (WP3), feedback, the privacy policy, terms and support, the
 * app's version, signing out, and deleting the account: findable without scrolling past anything hidden, and marked
 * as what cannot be undone.
 */
export function ProfileScreen() {
  const scope = useAccountScope();
  if (!scope) return null; // signed out: the guard is about to take this screen away
  return <Profile key={scope.key} scope={scope} />;
}

const LEGAL: readonly LegalDoc[] = ["privacy", "terms", "support"];

function Profile({ scope }: { scope: AccountScope }) {
  const t = useText();
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const { locale } = useLocaleChoice();
  const { signingOut, signOut } = useSignOut(scope.runtime);
  const { me, household } = scope;

  const openLegal = async (doc: LegalDoc) => {
    try {
      await WebBrowser.openBrowserAsync(legalUrl(scope.runtime.config.apiBaseUrl, doc, locale), {
        controlsColor: colors.accentFg,
      });
    } catch {
      Alert.alert(t("mobile.profile.legal.failed"));
    }
  };

  if (me.data === undefined)
    return (
      <Screen edges={[]}>
        {me.error ? (
          <LoadFailed
            error={me.error}
            onRetry={() => void me.refetch()}
            retrying={me.isFetching}
            t={t}
          />
        ) : (
          <Loading label={t("common.loading")} />
        )}
      </Screen>
    );

  const data = me.data;
  const version = versionLine(
    Constants.expoConfig?.version,
    Constants.expoConfig?.ios?.buildNumber ?? null,
  );
  const others = data.households.length;
  return (
    <Screen
      edges={[]}
      refreshControl={
        <RefreshControl onRefresh={() => void me.refetch()} refreshing={me.isRefetching} />
      }
    >
      <View style={styles.who}>
        <Monogram name={data.displayName ?? data.email ?? ""} />
        <View style={styles.whoText}>
          <Text numberOfLines={2} serif variant="headline">
            {data.displayName ?? t("profile.unnamed")}
          </Text>
          {data.email ? (
            <Text numberOfLines={1} tone="ink3" variant="small">
              {data.email}
            </Text>
          ) : null}
        </View>
      </View>

      <Section variant="group" title={t("profile.accountSection")}>
        <ListRow
          accessibilityHint={t("mobile.profile.name.hint")}
          icon="person"
          onPress={() => router.push("/profile/name")}
          subtitle={t("profile.nameLabel")}
          title={data.displayName ?? t("profile.unnamed")}
        />
        <ListRow icon="envelope" subtitle={t("profile.emailLabel")} title={data.email ?? "—"} />
      </Section>

      <Section variant="group" title={t("profile.householdSection")}>
        {household ? (
          <ListRow
            icon="house"
            onPress={() =>
              router.push({ pathname: "/profile/household", params: { id: household.id } })
            }
            subtitle={`${household.role === "owner" ? t("profile.roleOwner") : t("profile.roleMember")} · ${t("profile.memberCount", { count: household.memberCount })}`}
            title={household.name}
          />
        ) : null}
        <ListRow
          icon="arrow.left.arrow.right"
          onPress={() => router.push("/profile/households")}
          title={t("profile.yourHouseholds")}
          value={String(others)}
        />
      </Section>

      <Section variant="group" title={t("mobile.profile.settingsSection")}>
        <ListRow
          icon="globe"
          onPress={() => router.push("/profile/language")}
          title={t("profile.languageLabel")}
          value={locale === "nl" ? t("profile.languageDutch") : t("profile.languageEnglish")}
        />
        <ListRow
          icon="lock"
          onPress={() => router.push("/profile/security")}
          title={t("mobile.profile.security")}
        />
        <ListRow
          icon="text.viewfinder"
          onPress={() => router.push("/consent")}
          title={t("mobile.profile.labelReading")}
        />
      </Section>

      <Section variant="group" title={t("mobile.profile.helpSection")}>
        <ListRow
          icon="bubble.left"
          onPress={() => router.push("/profile/feedback")}
          subtitle={t("feedback.entryBody")}
          title={t("feedback.entryTitle")}
        />
        {LEGAL.map((doc) => (
          <ListRow
            accessibilityHint={t("mobile.profile.legal.hint")}
            icon={
              doc === "privacy"
                ? "hand.raised"
                : doc === "terms"
                  ? "doc.text"
                  : "questionmark.circle"
            }
            key={doc}
            onPress={() => void openLegal(doc)}
            title={t(`mobile.profile.legal.${doc}`)}
          />
        ))}
      </Section>

      <Button
        busy={signingOut}
        kind="secondary"
        label={signingOut ? t("mobile.shell.signingOut") : t("profile.signOut")}
        onPress={() => void signOut()}
      />

      <Section variant="group" title={t("profile.dangerSection")} tone="danger">
        <ListRow
          accessibilityHint={t("mobile.profile.deleteAccount.rowHint")}
          destructive
          icon="trash"
          onPress={() => router.push("/profile/delete-account")}
          subtitle={t("mobile.profile.deleteAccount.rowBody")}
          title={t("mobile.profile.deleteAccount.row")}
        />
      </Section>

      <View accessible style={styles.footer}>
        <Text tone="ink3" variant="small">
          {version ? t("mobile.profile.version", { version }) : APP_NAME}
        </Text>
      </View>
    </Screen>
  );
}

/** The web's PersonAvatar without a photo: the first letter of the name, round, in the accent. Decorative. */
function Monogram({ name }: { name: string }) {
  const styles = useStyles();
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.monogram}
    >
      <Text maxFontSizeMultiplier={1} serif style={styles.initial} tone="onAccent">
        {initial}
      </Text>
    </View>
  );
}

const MONOGRAM = 72;

const useStyles = makeStyles(({ colors }) => ({
  footer: { alignItems: "center", paddingVertical: space.md },
  who: { flexDirection: "row", alignItems: "center", gap: space.lg, paddingTop: space.md },
  whoText: { flex: 1, gap: space.xxs },
  monogram: {
    width: MONOGRAM,
    height: MONOGRAM,
    borderRadius: MONOGRAM / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.accent,
  },
  initial: { fontSize: 36, lineHeight: 40 },
}));
