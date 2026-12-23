"use client";

import { useTranslations } from "next-intl";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  SOMMELIER_SEARCH_MIN,
  SOMMELIER_TITLE_MAX,
  type SommelierConversationSummary,
  type SommelierSearchResult,
} from "@cellr/domain";
import { useOffline } from "@/ui/app-shell/connection-notice";
import { Button } from "@/ui/button";
import { cn } from "@/ui/cn";
import { ConfirmSheet } from "@/ui/confirm-sheet";
import { CloseIcon, DotsIcon, PinIcon, PlusIcon, SearchIcon } from "@/ui/icons";
import { Menu } from "@/ui/menu";
import { Skeleton } from "@/ui/skeleton";
import { useToast } from "@/ui/toast";
import {
  changeFailedMessage,
  confirmationStands,
  useConversationSearch,
  householdChanged,
  listHousehold,
  useDeleteAllConversations,
  useDeleteConversation,
  useUpdateConversation,
  type DeleteAll,
  type useConversationList,
} from "./hooks";
import { allConversations, grouped, today, type Group, type HistoryKeys } from "./store";

const never = () => () => {};

interface HistoryPanelProps {
  keys: HistoryKeys;
  list: ReturnType<typeof useConversationList>;
  /** The list came back for another household (changed on another device): the page is being drawn again for it. */
  moved: boolean;
  /** The open conversation's id; null while a new one is open. */
  activeId: string | null;
  /** A conversation a question is on its way in: it cannot be deleted under that question. */
  busyId: string | null;
  /** A question is on its way somewhere: "delete all" waits for it. */
  busy: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
  /** The open conversation was deleted: a new one is open, and the keyboard goes to its question box. */
  onOpenDeleted: () => void;
  /** "sheet": on a phone, in a sheet that already has the title and a close button. */
  variant: "aside" | "sheet";
}

/**
 * The sommelier's history: new conversation, search, pinned conversations, then the rest by the day of their last
 * question. One component for the desktop panel and the phone's sheet. Nothing here asks the sommelier anything:
 * it reads and changes the person's own list.
 *
 * Keys: Arrow Up and Down move through the conversations (from the search box, Arrow Down enters the list), Home
 * and End go to the first and the last, Enter opens, F2 renames; each row's menu is one Tab further.
 */
export function HistoryPanel({
  keys,
  list,
  moved,
  activeId,
  busyId,
  busy,
  onOpen,
  onNew,
  onOpenDeleted,
  variant,
}: HistoryPanelProps) {
  const t = useTranslations("sommelier.history");
  const tc = useTranslations("common");
  const te = useTranslations();
  const toast = useToast();
  const offline = useOffline();
  const [text, setText] = useState("");
  const search = useConversationSearch(keys, text);
  const [renaming, setRenaming] = useState<string | null>(null);
  // A delete's confirmation holds what the person was shown when it opened: the conversation, the household of the
  // list on screen, and (for all of them) how many there were. The delete sends that household, never the one the
  // list holds by the time it is confirmed.
  const [deleting, setDeleting] = useState<{
    conversation: SommelierConversationSummary;
    householdId: string;
  } | null>(null);
  const [deletingAll, setDeletingAll] = useState<DeleteAll | null>(null);
  const update = useUpdateConversation(keys, (error) =>
    toast.show(
      changeFailedMessage(error, (k) => te(k), t("changeFailed")),
      { tone: "error" },
    ),
  );
  const remove = useDeleteConversation(keys);
  const removeAll = useDeleteAllConversations(keys);
  const rows = useRef<HTMLDivElement>(null);

  const conversations = allConversations(list.data);
  const first = list.data?.pages[0];
  const total = first?.total ?? conversations.length;
  const household = listHousehold(list.data);
  // The list was read again for another household while a confirmation was open: it no longer says what is on
  // screen, so it closes (nothing is deleted), for good: set while drawing, as React does for state that follows
  // what it is given, so it is closed before it is ever drawn with the other household's list.
  if (!confirmationStands(deleting, list.data)) setDeleting(null);
  if (!confirmationStands(deletingAll, list.data)) setDeletingAll(null);
  // The day's headings follow this device's clock and time zone, which the server does not know: the page as it
  // arrives lists the conversations without headings, and the browser adds them (no mismatch between the two). The
  // day is read at every drawing, so a list left open overnight regroups with its next change.
  const day = useSyncExternalStore(never, today, () => null);
  const groups: Array<{ group: Group | null; conversations: SommelierConversationSummary[] }> =
    day === null ? [{ group: null, conversations }] : grouped(conversations, day);
  const root = useRef<HTMLDivElement>(null);

  const rowButtons = () => [
    ...(rows.current?.querySelectorAll<HTMLButtonElement>("[data-history-row]") ?? []),
  ];
  const move = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("input, [role='menu']")) return;
    const all = rowButtons();
    if (all.length === 0) return;
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to =
      e.key === "ArrowDown"
        ? Math.min(all.length - 1, at + 1)
        : e.key === "ArrowUp"
          ? Math.max(0, at - 1)
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? all.length - 1
              : -1;
    if (to < 0) return;
    e.preventDefault();
    all[to]?.focus();
  };

  const rename = (conversation: SommelierConversationSummary, title: string) => {
    setRenaming(null);
    const next = title.trim().replace(/\s+/g, " ");
    if (next === "" || next === conversation.title) return;
    update.mutate({ conversation, change: { title: next } });
  };

  const row = (conversation: SommelierConversationSummary, result?: SommelierSearchResult) => (
    <Row
      key={conversation.id}
      conversation={conversation}
      result={result}
      query={result ? search.settled : ""}
      active={conversation.id === activeId}
      renaming={renaming === conversation.id}
      onOpen={() => onOpen(conversation.id)}
      onRename={(title) => rename(conversation, title)}
      onCancelRename={() => setRenaming(null)}
      onStartRename={() => setRenaming(conversation.id)}
      onPin={() => update.mutate({ conversation, change: { pinned: !conversation.pinned } })}
      onDelete={() => household && setDeleting({ conversation, householdId: household })}
      deletable={conversation.id !== busyId}
      large={variant === "sheet"}
    />
  );

  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col" data-testid="sommelier-history">
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="secondary"
          size={variant === "sheet" ? "lg" : "md"}
          className="min-w-0 flex-1 justify-start gap-2"
          onClick={onNew}
          data-testid="history-new"
        >
          <PlusIcon size={18} className="shrink-0" />
          <span className="truncate">{t("new")}</span>
        </Button>
      </div>

      <div className="relative mt-3 shrink-0">
        <SearchIcon
          size={16}
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3"
        />
        <input
          type="search"
          aria-label={t("search")}
          placeholder={t("search")}
          value={text}
          maxLength={100}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              rowButtons()[0]?.focus();
            } else if (e.key === "Escape" && text !== "") {
              // Clears the search first; a second Escape is the sheet's (it closes).
              e.preventDefault();
              e.stopPropagation();
              setText("");
            }
          }}
          className={cn(
            "w-full min-w-0 rounded-control border border-hairline bg-surface pl-10 pr-10 text-ink placeholder:text-ink-3",
            "transition-colors duration-quick ease-cellr focus-visible:border-accent-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg/30",
            "[&::-webkit-search-cancel-button]:hidden",
            // 16px on a phone: a smaller field makes iOS zoom the page in when it takes focus.
            variant === "sheet" ? "h-12 text-body" : "h-11 text-body lg:h-10 lg:text-small",
          )}
        />
        {text !== "" && (
          <button
            type="button"
            aria-label={t("clearSearch")}
            onClick={() => setText("")}
            className={cn(
              "absolute top-1/2 grid -translate-y-1/2 place-items-center rounded-full text-ink-3 transition-colors duration-quick hover:bg-raised hover:text-ink",
              // A full touch target on a phone; the desktop's smaller field keeps a smaller button.
              variant === "sheet" ? "right-0.5 size-11" : "right-0 size-11 lg:right-0.5 lg:size-9",
            )}
          >
            <CloseIcon size={16} />
          </button>
        )}
      </div>

      {offline && (
        <p className="mt-3 shrink-0 rounded-control bg-raised px-3 py-2 text-caption text-ink-2">
          {t("offline")}
        </p>
      )}

      {/* The list scrolls by itself; what is above and below it stays in view. */}
      <div
        ref={rows}
        onKeyDown={move}
        className="-mx-2 mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2"
      >
        {text.trim() !== "" ? (
          <section aria-label={t("results")} data-testid="history-results">
            {text.trim().length < SOMMELIER_SEARCH_MIN ? (
              <Note>{t("searchHint")}</Note>
            ) : search.isError ? (
              <Problem
                text={t("searchFailed")}
                retry={tc("retry")}
                onRetry={() => search.refetch()}
              />
            ) : offline && !search.data ? (
              // Nothing to wait for without a connection.
              <Note>{t("searchOffline")}</Note>
            ) : !search.data || search.settled !== text.trim() ? (
              <RowsSkeleton label={tc("loading")} />
            ) : search.data.results.length === 0 ? (
              <Note>{t("noResults", { query: search.settled })}</Note>
            ) : (
              <>
                {/* Said once to a screen reader when the results are there. */}
                <p role="status" className="sr-only">
                  {t("resultCount", { count: search.data.results.length })}
                </p>
                <ul className="flex flex-col gap-0.5">
                  {search.data.results.map((r) => row(r.conversation, r))}
                </ul>
              </>
            )}
          </section>
        ) : list.isPending || moved ? (
          <RowsSkeleton label={tc("loading")} />
        ) : list.isError && conversations.length === 0 ? (
          <Problem text={t("loadFailed")} retry={tc("retry")} onRetry={() => list.refetch()} />
        ) : conversations.length === 0 ? (
          <div className="px-2 py-6 text-center" data-testid="history-empty">
            <p className="font-display text-title text-ink">{t("emptyTitle")}</p>
            <p className="mt-1 text-small text-ink-2">{t("emptyBody")}</p>
          </div>
        ) : (
          <nav aria-label={t("title")}>
            {groups.map(({ group, conversations: inGroup }) =>
              group === null ? (
                <ul key="all" className="mb-3 flex flex-col gap-0.5">
                  {inGroup.map((c) => row(c))}
                </ul>
              ) : (
                <section
                  key={group}
                  aria-labelledby={`history-${variant}-${group}`}
                  className="mb-3"
                >
                  <h3
                    id={`history-${variant}-${group}`}
                    className="px-2 pb-1 pt-2 text-caption font-medium uppercase tracking-[0.14em] text-bronze"
                  >
                    {t(`group.${group}`)}
                  </h3>
                  <ul className="flex flex-col gap-0.5">{inGroup.map((c) => row(c))}</ul>
                </section>
              ),
            )}
            {list.hasNextPage && (
              <Button
                variant="ghost"
                size={variant === "sheet" ? "md" : "sm"}
                block
                onClick={() => void list.fetchNextPage()}
                loading={list.isFetchingNextPage}
                data-testid="history-more"
              >
                {t("more")}
              </Button>
            )}
            {list.isError && <Note>{t("loadFailed")}</Note>}
          </nav>
        )}
      </div>

      <footer className="shrink-0 border-t border-hairline pt-3">
        <p className="text-caption text-ink-3" data-testid="history-retention">
          {t("private")}{" "}
          {first
            ? first.retentionDays === null
              ? t("keptUntilDeleted")
              : t("keptDays", { days: first.retentionDays })
            : ""}
        </p>
        {conversations.length > 0 && household && !moved && (
          <button
            type="button"
            onClick={() => setDeletingAll({ householdId: household, count: total })}
            disabled={busy}
            data-testid="history-delete-all"
            className="mt-1 inline-flex h-11 items-center text-small font-medium text-danger underline-offset-4 hover:underline disabled:opacity-45 lg:h-9"
          >
            {t("deleteAll")}
          </button>
        )}
      </footer>

      <ConfirmSheet
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t("deleteTitle")}
        body={t("deleteBody", { title: deleting?.conversation.title ?? "" })}
        confirmLabel={t("deleteConfirm")}
        loading={remove.isPending}
        onConfirm={() => {
          if (!deleting) return;
          const wasOpen = deleting.conversation.id === activeId;
          remove.mutate(
            { id: deleting.conversation.id, householdId: deleting.householdId },
            {
              onSuccess: () => {
                setDeleting(null);
                toast.show(t("deleted"));
                // The row that had the keyboard is gone: it goes to the new conversation's question box when the
                // open one was deleted, otherwise to the top of the list (never to nowhere).
                if (wasOpen && variant === "aside") onOpenDeleted();
                else
                  window.setTimeout(
                    () =>
                      root.current
                        ?.querySelector<HTMLElement>("[data-testid='history-new']")
                        ?.focus(),
                    0,
                  );
              },
              onError: (error) => {
                setDeleting(null);
                toast.show(t(householdChanged(error) ? "householdChanged" : "deleteFailed"), {
                  tone: "error",
                });
              },
            },
          );
        }}
      />
      <ConfirmSheet
        open={deletingAll !== null}
        onClose={() => setDeletingAll(null)}
        title={t("deleteAllTitle")}
        body={t("deleteAllBody", { count: deletingAll?.count ?? 0 })}
        confirmLabel={t("deleteAllConfirm")}
        loading={removeAll.isPending}
        onConfirm={() =>
          deletingAll &&
          removeAll.mutate(deletingAll, {
            onSuccess: () => {
              setDeletingAll(null);
              toast.show(t("deletedAll"));
              window.setTimeout(
                () =>
                  root.current?.querySelector<HTMLElement>("[data-testid='history-new']")?.focus(),
                0,
              );
            },
            onError: (error) => {
              if (householdChanged(error)) setDeletingAll(null);
              toast.show(t(householdChanged(error) ? "householdChanged" : "deleteFailed"), {
                tone: "error",
              });
            },
          })
        }
      />
    </div>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="px-2 py-4 text-small text-ink-2">{children}</p>
);

function Problem({ text, retry, onRetry }: { text: string; retry: string; onRetry: () => void }) {
  return (
    <div role="alert" className="px-2 py-4">
      <p className="text-small text-ink">{text}</p>
      <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
        {retry}
      </Button>
    </div>
  );
}

function RowsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-2 px-2 py-3">
      {[72, 88, 64, 80].map((w) => (
        <Skeleton key={w} className="h-5 rounded-full" style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

/** The words that were searched for, marked where they stand (literal text, as the search itself reads it). */
function Marked({ text, query }: { text: string; query: string }) {
  const at = query === "" ? -1 : text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-[4px] bg-accent/15 px-0.5 text-ink">
        {text.slice(at, at + query.length)}
      </mark>
      {text.slice(at + query.length)}
    </>
  );
}

function Row({
  conversation,
  result,
  query,
  active,
  renaming,
  onOpen,
  onRename,
  onCancelRename,
  onStartRename,
  onPin,
  onDelete,
  deletable,
  large,
}: {
  conversation: SommelierConversationSummary;
  result?: SommelierSearchResult | undefined;
  query: string;
  active: boolean;
  renaming: boolean;
  onOpen: () => void;
  onRename: (title: string) => void;
  onCancelRename: () => void;
  onStartRename: () => void;
  onPin: () => void;
  onDelete: () => void;
  deletable: boolean;
  large: boolean;
}) {
  const t = useTranslations("sommelier.history");
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Leaving the field keeps what was typed; Escape leaves it as it was (and must not be taken for a blur's save).
  const cancelled = useRef(false);
  // Ended with Enter or Escape: the keyboard goes back to the row. Ended by going elsewhere (a click, Tab): it
  // stays where the person put it.
  const byKey = useRef(false);
  useEffect(() => {
    if (renaming) {
      cancelled.current = false;
      byKey.current = false;
      input.current?.focus();
      input.current?.select();
    } else if (byKey.current) {
      byKey.current = false;
      button.current?.focus();
    }
  }, [renaming]);

  return (
    <li
      data-testid="history-row"
      data-active={active || undefined}
      className={cn(
        "group relative flex items-center rounded-control transition-colors duration-quick ease-cellr",
        active ? "bg-raised" : "hover:bg-raised/70 focus-within:bg-raised/70",
      )}
    >
      {/* The open conversation: a bar at its side as well as its tone, so it does not depend on colour alone. */}
      {active && (
        <span
          aria-hidden="true"
          className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-accent-fg forced-colors:bg-[Highlight]"
        />
      )}
      {renaming ? (
        <input
          ref={input}
          aria-label={t("renameLabel")}
          defaultValue={conversation.title}
          maxLength={SOMMELIER_TITLE_MAX}
          enterKeyHint="done"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              byKey.current = true;
              e.currentTarget.blur();
            } else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              cancelled.current = true;
              byKey.current = true;
              onCancelRename();
            }
          }}
          onBlur={(e) => (cancelled.current ? undefined : onRename(e.currentTarget.value))}
          className={cn(
            "m-1 min-w-0 flex-1 rounded-[10px] border border-accent-fg bg-surface px-2 text-body text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-fg/30",
            large ? "h-10" : "h-9 lg:text-small",
          )}
        />
      ) : (
        <button
          ref={button}
          type="button"
          data-history-row
          aria-current={active ? "true" : undefined}
          onClick={onOpen}
          onKeyDown={(e) => {
            if (e.key === "F2") {
              e.preventDefault();
              onStartRename();
            }
          }}
          className={cn(
            "flex min-w-0 flex-1 flex-col justify-center rounded-control pl-3 pr-1 text-left",
            result?.snippet ? "py-2" : large ? "h-12" : "h-11 lg:h-10",
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {conversation.pinned && (
              <PinIcon size={13} className="shrink-0 text-bronze" aria-hidden="true" />
            )}
            <span
              className={cn(
                "truncate text-body lg:text-small",
                active ? "font-medium text-ink" : "text-ink-2 group-hover:text-ink",
              )}
            >
              {result?.matchedIn === "title" ? (
                <Marked text={conversation.title} query={query} />
              ) : (
                conversation.title
              )}
            </span>
            {conversation.pinned && <span className="sr-only">, {t("pinned")}</span>}
          </span>
          {result?.snippet && (
            <span className="mt-0.5 line-clamp-2 text-caption text-ink-3">
              <span className="sr-only">{t(`matched.${result.matchedIn}`)}: </span>
              <Marked text={result.snippet} query={query} />
            </span>
          )}
        </button>
      )}
      {!renaming && (
        <Menu
          label={t("actions", { title: conversation.title })}
          triggerClassName={cn(
            "grid shrink-0 place-items-center rounded-full text-ink-3 transition-colors duration-quick hover:bg-surface hover:text-ink aria-expanded:bg-surface aria-expanded:text-ink",
            large ? "size-11" : "size-11 lg:size-9",
          )}
          items={[
            { key: "rename", label: t("rename"), onSelect: onStartRename },
            {
              key: "pin",
              label: conversation.pinned ? t("unpin") : t("pin"),
              onSelect: onPin,
            },
            {
              key: "delete",
              label: t("delete"),
              tone: "danger",
              onSelect: onDelete,
              disabled: !deletable,
            },
          ]}
        >
          <DotsIcon size={18} />
        </Menu>
      )}
    </li>
  );
}
