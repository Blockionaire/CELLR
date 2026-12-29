import {
  attributionLine,
  noEndorsement,
  originLabel,
  safeHttpUrl,
  SOURCES_FRESHNESS,
  type SourceNotice,
  type WineSourcesView,
} from "@cellr/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect, useIsFocused } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useLocale, useTranslations } from "use-intl";
import { ApiError } from "../../api/client";
import { wineSourcesKey } from "../../api/keys";
import { fetchSources } from "../../api/wines";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Fold } from "../../ui/fold";
import { Loading } from "../../ui/loading";
import { Notice } from "../../ui/states";
import { Eyebrow, Text } from "../../ui/text";
import { makeStyles, useTheme } from "../../ui/theme";
import { MIN_TOUCH, space } from "../../ui/tokens";
import type { CellarContext } from "./hooks";
import {
  joinWords,
  sourcesInterval,
  sourcesOf,
  sourcesTrusted,
  type SourcedInsight,
  type SourcedPage,
} from "./origins";
import { useErrorText } from "./parts";

const notShown = (error: unknown) => error instanceof ApiError && error.code === "NOT_FOUND";

/**
 * SOURCES & RELIABILITY (`GET /wines/:id/sources`), as the web's folded section
 * (apps/web/src/features/sources/sources-section.tsx): where what the page shows comes from, in at most four groups
 * the domain sorts (`wineSourcesView`). A source is named only while the server credits it, so the answer is kept
 * exactly as briefly as on the web (SOURCES_FRESHNESS), and when it could not be asked again it is not shown from
 * memory. It is asked again by itself only while it can be read: the section open and this page on screen. Opened, or
 * come back to, an answer that has grown too old is asked again before it is shown. A server that does not show sources answers 404:
 * then there is no section.
 *
 * Links open in the iPhone's own browser sheet; nothing of a source is loaded here.
 */
export function SourcesSection({
  context,
  detail,
  insight,
  queryKey: keptAt,
}: {
  context: CellarContext;
  detail: SourcedPage;
  insight: SourcedInsight | null | undefined;
  /** Where the answer is kept, for a page that is not a vintage's: a wish's card (`wishSourcesKey`). */
  queryKey?: readonly unknown[];
}) {
  const { runtime, userId, householdId } = context;
  const t = useTranslations("sources");
  const tCommon = useTranslations("common");
  const tCellar = useTranslations("mobile.cellar");
  const errorMessage = useErrorText();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [trusted, setTrusted] = useState(false);
  const watched = useIsFocused() && open;
  const queryKey = useMemo(
    () => keptAt ?? wineSourcesKey(userId, householdId ?? "none", detail.vintageId),
    [keptAt, userId, householdId, detail.vintageId],
  );
  const sources = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchSources(runtime.api, detail.wine.id, signal),
    enabled: householdId !== null,
    staleTime: SOURCES_FRESHNESS.freshMs,
    gcTime: SOURCES_FRESHNESS.everyMs,
    refetchOnMount: "always",
    refetchInterval: (query) => sourcesInterval(watched, notShown(query.state.error)),
  });
  const { refetch } = sources;
  useFocusEffect(
    useCallback(() => {
      if (!open) return;
      let here = true;
      const trust = () => {
        if (here) setTrusted(true);
      };
      if (sourcesTrusted(client.getQueryState(queryKey)?.dataUpdatedAt, Date.now())) trust();
      else void refetch().then(trust, trust);
      return () => {
        here = false;
        setTrusted(false);
      };
    }, [open, client, queryKey, refetch]),
  );
  if (notShown(sources.error) || (!sources.error && !sources.data)) return null;
  return (
    <Fold description={t("hint")} onToggle={setOpen} title={t("title")}>
      {sources.error || !sources.data ? (
        <Notice
          action={{
            label: tCommon("retry"),
            onPress: () => void sources.refetch(),
            busy: sources.isFetching,
          }}
          message={tCellar("sources.failed")}
          note={errorMessage(sources.error)}
          tone="info"
        />
      ) : !trusted ? (
        <Loading label={tCommon("loading")} shape="lines" />
      ) : (
        <Sources view={sourcesOf(detail, sources.data, insight)} />
      )}
    </Fold>
  );
}

const langOf = (locale: string) => (locale === "nl" ? "nl" : "en");

function Group({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.group}>
      <Eyebrow accessibilityRole="header">{title}</Eyebrow>
      {children}
    </View>
  );
}

/** A page outside the app, on a line of its own so that it is 44 points high. */
function Outside({ url, children }: { url: string; children: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const open = () =>
    void WebBrowser.openBrowserAsync(url, { controlsColor: colors.accentFg }).catch(
      () => undefined,
    );
  return (
    <Pressable
      accessibilityLabel={children}
      accessibilityRole="link"
      onPress={open}
      style={({ pressed }) => [styles.link, pressed ? styles.pressed : null]}
    >
      <Text style={styles.underlined} tone="accent" variant="small" weight="medium">
        {children}
      </Text>
    </Pressable>
  );
}

/** One external source: its credit, and behind "licence and details" everything its licence asks for. */
function Credit({ notice, lead }: { notice: SourceNotice; lead?: string }) {
  const styles = useStyles();
  const t = useTranslations("sources");
  const locale = useLocale();
  const lang = langOf(locale);
  const [open, setOpen] = useState(false);
  const licence = safeHttpUrl(notice.licenseUrl);
  const record = safeHttpUrl(notice.sourceUrl);
  const about = [
    notice.datasetVersion ? t("dataset", { version: notice.datasetVersion }) : null,
    notice.retrievedAt
      ? t("retrieved", {
          date: new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
            new Date(notice.retrievedAt),
          ),
        })
      : null,
  ].filter((part): part is string => part !== null);
  return (
    <Card>
      <Text variant="small">{lead ?? t("alsoListed", { provider: notice.providerName })}</Text>
      <Quiet>{attributionLine(notice, lang)}</Quiet>
      {open ? (
        <View style={styles.details}>
          <Fact label={t("license")}>
            {licence ? (
              <Outside url={licence}>{notice.license}</Outside>
            ) : (
              <Quiet>{notice.license}</Quiet>
            )}
          </Fact>
          <Fact label={t("record")}>
            {record ? (
              <Outside url={record}>{notice.externalId}</Outside>
            ) : (
              <Quiet>{notice.externalId}</Quiet>
            )}
            {about.length > 0 ? <Quiet>{about.join(" · ")}</Quiet> : null}
          </Fact>
          {notice.modified ? (
            <Fact label={t("changes")}>
              <Quiet>{notice.modificationNotice ?? t("changesDefault")}</Quiet>
            </Fact>
          ) : null}
          <Fact label={t("relation")}>
            <Quiet>{`${t("notVerifiedBySource")} ${noEndorsement(notice.providerName, lang)}`}</Quiet>
          </Fact>
          {notice.legalNotice ? (
            <Fact label={t("legal")}>
              <Quiet>{notice.legalNotice}</Quiet>
            </Fact>
          ) : null}
        </View>
      ) : (
        <Button kind="quiet" label={t("creditMore")} onPress={() => setOpen(true)} />
      )}
    </Card>
  );
}

function Quiet({ children }: { children: string }) {
  return (
    <Text tone="ink2" variant="small">
      {children}
    </Text>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View>
      <Text variant="small" weight="medium">
        {label}
      </Text>
      {children}
    </View>
  );
}

/** Who says this is this wine: CELLR's own catalogue check (with its pages), or the household itself. */
function Identity({ identity }: { identity: WineSourcesView["identity"] }) {
  const t = useTranslations("sources");
  const lang = langOf(useLocale());
  const pages = identity.catalogSources;
  return (
    <>
      <Text>{originLabel(identity.origin, lang)}</Text>
      {identity.origin === "user_provided" ? (
        <Quiet>{t("ownWine")}</Quiet>
      ) : pages.length > 0 ? (
        <View>
          <Quiet>{t("checkedWith")}</Quiet>
          {pages.map((page) =>
            page.url ? (
              <Outside key={`${page.name}:${page.url}`} url={page.url}>
                {page.name}
              </Outside>
            ) : (
              <Quiet key={page.name}>{page.name}</Quiet>
            ),
          )}
        </View>
      ) : (
        <Quiet>{t("checkedNoPages")}</Quiet>
      )}
      {identity.external.map((notice) => (
        <Credit key={`${notice.providerId}:${notice.externalId}`} notice={notice} />
      ))}
      {identity.derivedFrom.length > 0 ? (
        <>
          <Quiet>
            {identity.derivedFrom.some((n) => n.matchesRecord === false)
              ? t("derivedFromChanged")
              : t("derivedFrom")}
          </Quiet>
          {identity.derivedFrom.map((notice) => (
            <Credit
              key={`${notice.providerId}:${notice.externalId}`}
              lead={t("derivedLead", { provider: notice.providerName })}
              notice={notice}
            />
          ))}
        </>
      ) : null}
    </>
  );
}

function Sources({ view }: { view: WineSourcesView }) {
  const t = useTranslations("sources");
  const tVintage = useTranslations("vintage");
  const locale = useLocale();
  const lang = langOf(locale);
  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
  const field = (name: WineSourcesView["characteristics"][number]["field"]) =>
    name === "type"
      ? tVintage("style")
      : name === "countryCode"
        ? tVintage("country")
        : tVintage(name);
  const characteristics = joinWords(
    view.characteristics.map((c) => field(c.field)),
    locale,
  );
  const yours = joinWords(
    view.yours.map((line) => t(`yours.${line.kind}`, { count: line.count })),
    locale,
  );
  return (
    <>
      <Group title={t("identityTitle")}>
        <Identity identity={view.identity} />
      </Group>
      {view.characteristics.length > 0 ? (
        <Group title={t("characteristicsTitle")}>
          <Quiet>{`${characteristics}: ${originLabel(view.identity.origin, lang)}`}</Quiet>
        </Group>
      ) : null}
      {view.ai.length > 0 ? (
        <Group title={t("aiTitle")}>
          <Quiet>{t("aiCaveat")}</Quiet>
          {view.ai.map((line) => (
            <View key={line.kind}>
              <Text variant="small">
                {`${t(`ai.${line.kind}`)}${line.at ? ` · ${day(line.at)}` : ""}`}
              </Text>
              {line.kind === "profile" && line.researched === false ? (
                <Quiet>{t("aiNotResearched")}</Quiet>
              ) : null}
              {line.pages.length > 0 ? <Quiet>{t("aiPages")}</Quiet> : null}
              {line.pages.map((page) => (
                <Outside key={page.url} url={page.url}>
                  {page.name}
                </Outside>
              ))}
            </View>
          ))}
        </Group>
      ) : null}
      {view.yours.length > 0 ? (
        <Group title={t("yoursTitle")}>
          <Quiet>{`${yours}. ${t("yoursPrivate")}`}</Quiet>
        </Group>
      ) : null}
    </>
  );
}

const useStyles = makeStyles(() => ({
  group: { gap: space.sm },
  details: { gap: space.md },
  link: { minHeight: MIN_TOUCH, justifyContent: "center" },
  underlined: { textDecorationLine: "underline" },
  pressed: { opacity: 0.7 },
}));
