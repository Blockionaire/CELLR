import Constants from "expo-constants";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef, useState } from "react";
import { Alert, RefreshControl, View } from "react-native";
import { ApiError } from "../../api/client";
import { wineConsentOf } from "../../api/consent";
import { APP_NAME } from "../../config/app-name";
import { exportDevice } from "../../device/export-file";
import { useLocaleChoice } from "../../i18n/provider";
import { Button } from "../../ui/button";
import { ListRow } from "../../ui/list-row";
import { Loading } from "../../ui/loading";
import { Screen } from "../../ui/screen";
import { Notice } from "../../ui/states";
import { Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { space } from "../../ui/tokens";
import { consentStatusText } from "../consent/copy";
import { useUnsureWithdrawal } from "../consent/hooks";
import { FriendsEntry } from "../friends/entry";
import { errorText } from "../places/copy";
import { sessionGone } from "../places/writes";
import { AvatarEditor } from "./avatar-editor";
import { useContribution } from "./contribution";
import { ContributionSection } from "./contribution-section";
import { exportMyData } from "./export";
import { useAccountScope, useText, type AccountScope } from "./hooks";
import { legalUrl, versionLine, type LegalDoc } from "./model";
import { Section } from "../../ui/section";
import { LoadFailed } from "./parts";
import { OfflineLine } from "./offline-line";
import { DELETE_ACCOUNT_ROUTES } from "./routes";
import { useSignOut } from "./use-sign-out";

/**
 * PROFILE (WP8), after the web's Profile: who I am (photo, name, e-mail), my household and the others, the ways into the
 * wishlist, my ratings, my taste profile and Insights (features/wishlist, ratings, taste, insights), the language, the
 * rows to sign-in and security (WP1) and label reading (WP3), helping the shared wine list, feedback, the privacy policy, terms and support, a copy
 * of my data (export.ts), how much of the cellar opens without internet (offline-line.tsx), the app's version, signing out, and deleting the account: findable without scrolling past
 * anything hidden, and marked as what cannot be undone.
 *
 * The profile photo is shown, taken or chosen, replaced and taken off (avatar-editor.tsx).
 */
export function ProfileScreen() {
  const scope = useAccountScope();
  if (!scope) return null; // signed out: the guard is about to take this screen away
  return <Profile key={scope.key} scope={scope} />;
}

const LEGAL: readonly LegalDoc[] = ["privacy", "terms", "support", "sources"];
const LEGAL_ICONS = {
  privacy: "hand.raised",
  terms: "doc.text",
  support: "questionmark.circle",
  sources: "info.circle",
} as const satisfies Record<LegalDoc, string>;

function Profile({ scope }: { scope: AccountScope }) {
  const t = useText();
  const router = useRouter();
  const styles = useStyles();
  const { colors } = useTheme();
  const { locale } = useLocaleChoice();
  const { signingOut, signOut } = useSignOut(scope.runtime);
  const { me, household } = scope;
  const unsureWithdrawal = useUnsureWithdrawal(scope);
  const contribution = useContribution(scope);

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
        <RefreshControl
          onRefresh={() => {
            void me.refetch();
            void contribution.refetch();
          }}
          refreshing={me.isRefetching}
        />
      }
    >
      <Section variant="group" title={t("profile.accountSection")}>
        <AvatarEditor me={data} scope={scope} />
        <ListRow
          accessibilityHint={t("mobile.profile.name.hint")}
          icon="person"
          onPress={() => router.push("/profile/name")}
          subtitle={t("profile.nameLabel")}
          title={data.displayName ?? t("profile.unnamed")}
        />
        <ListRow icon="envelope" subtitle={t("profile.emailLabel")} title={data.email ?? "—"} />
        <FriendsEntry scope={scope} />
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

      <Section variant="group" title={t("mobile.mine.section")}>
        <ListRow
          icon="heart"
          onPress={() => router.push("/wishlist")}
          subtitle={t("mobile.mine.wishlist.row")}
          title={t("wishlist.title")}
        />
        <ListRow
          icon="star"
          onPress={() => router.push("/ratings")}
          subtitle={t("ratings.entryBody")}
          title={t("ratings.title")}
        />
        <ListRow
          icon="slider.horizontal.3"
          onPress={() => router.push("/taste-profile")}
          subtitle={t("taste.entryBody")}
          title={t("mobile.cellar.tiles.taste")}
        />
        <ListRow
          icon="chart.bar"
          onPress={() => router.push("/insights")}
          subtitle={t("mobile.mine.insights.row")}
          title={t("insightsPage.title")}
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
          subtitle={consentStatusText(
            t,
            wineConsentOf(data, { production: scope.runtime.production }),
            unsureWithdrawal,
            locale,
          )}
          title={t("mobile.profile.labelReading")}
        />
      </Section>

      <ContributionSection contribution={contribution} scope={scope} />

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
            icon={LEGAL_ICONS[doc]}
            key={doc}
            onPress={() => void openLegal(doc)}
            title={t(`mobile.profile.legal.${doc}`)}
          />
        ))}
      </Section>

      <YourData scope={scope} />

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
          onPress={() => router.push(DELETE_ACCOUNT_ROUTES.profile)}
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

/**
 * Bringing the old Wijnkelder app's cellar over (features/import), and "Download my data": one readable file through the
 * iOS share sheet (export.ts).
 */
function YourData({ scope }: { scope: AccountScope }) {
  const t = useText();
  const router = useRouter();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const running = useRef(false);
  const [state, setState] = useState<{ busy: boolean; error: unknown }>({
    busy: false,
    error: null,
  });
  const run = async () => {
    if (running.current) return;
    running.current = true;
    setState({ busy: true, error: null });
    let error: unknown = null;
    try {
      await exportMyData({
        api: scope.api,
        files: scope.runtime.files,
        device: exportDevice,
        current: () => mounted.current,
      });
    } catch (failure) {
      if (!sessionGone(failure)) error = failure;
    } finally {
      running.current = false;
    }
    if (mounted.current) setState({ busy: false, error });
  };
  return (
    <Section variant="group" title={t("profile.dataSection")}>
      <OfflineLine />
      <ListRow
        icon="square.and.arrow.down"
        onPress={() => router.push("/import")}
        subtitle={t("profile.importBody")}
        title={t("profile.importLink")}
      />
      <Text tone="ink2">{t("profile.exportBody")}</Text>
      <Button
        needsConnection
        accessibilityHint={t("mobile.profile.exportHint")}
        busy={state.busy}
        icon="square.and.arrow.up"
        kind="secondary"
        label={state.busy ? t("profile.exporting") : t("profile.exportLink")}
        onPress={() => void run()}
      />
      {state.error ? (
        <Notice
          message={
            state.error instanceof ApiError ? errorText(t, state.error) : t("profile.exportFailed")
          }
        />
      ) : null}
    </Section>
  );
}

const useStyles = makeStyles(() => ({
  footer: { alignItems: "center", paddingVertical: space.md },
}));
