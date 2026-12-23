"use client";

import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  ERROR_MESSAGES,
  type SommelierConversationList,
  type SommelierConversationPage,
  type SommelierConversationSummary,
} from "@cellr/domain";
import { errorMessage } from "@/lib/api";
import { buttonStyles } from "@/ui/button";
import { cn } from "@/ui/cn";
import { ClockIcon, PlusIcon } from "@/ui/icons";
import { Sheet } from "@/ui/sheet";
import { useToast } from "@/ui/toast";
import { useChatAsking } from "../hooks";
import { HistoryPanel } from "./history-panel";
import {
  forgetScope,
  listHousehold,
  scopeLoss,
  useActive,
  useConversationList,
  type ScopeLoss,
} from "./hooks";
import {
  allConversations,
  HISTORY_ROOT,
  historyKeys,
  isUuid,
  newDraft,
  opened,
  otherScopes,
  setActive,
  slotOf,
  staleThreads,
  waitingSlot,
  type Active,
  type HistoryKeys,
  type ThreadState,
} from "./store";

/** What the chat needs to know to be one conversation of the history (see `SommelierChat`). */
export interface ChatThread {
  /** Where the history of this person in this household is held. */
  keys: HistoryKeys;
  active: Active;
  /** The conversation as the page read it, when it is the one that is open. */
  initial: SommelierConversationPage | undefined;
  /** When the list last saw a question in it: newer than the turns on screen means another device asked. */
  knownActivity: string | undefined;
  /** Its title, once it has one. */
  title: string | undefined;
  /** The history's buttons, for the page's header. */
  actions: ReactNode;
  onNew: () => void;
  /** The conversations asked in last, for the start screen (from the list the panel already holds). */
  recent: readonly SommelierConversationSummary[];
  onOpen: (id: string) => void;
  /**
   * A request refused because the screen no longer shows the right history (the household changed elsewhere, or the
   * person is no longer a member): the screen deals with it, and true is returned. Anything else: false.
   */
  lose: (error: unknown) => boolean;
}

const PANEL_KEY = "cellr.sommelier.history";
const panelListeners = new Set<() => void>();
const readPanel = () => {
  try {
    return window.localStorage.getItem(PANEL_KEY) !== "closed";
  } catch {
    return true;
  }
};
/** The desktop panel: open until closed, remembered on this device. */
function usePanelOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    (l) => {
      panelListeners.add(l);
      return () => panelListeners.delete(l);
    },
    readPanel,
    () => true,
  );
  return [
    open,
    (next) => {
      try {
        window.localStorage.setItem(PANEL_KEY, next ? "open" : "closed");
      } catch {
        // only a convenience
      }
      for (const l of panelListeners) l();
    },
  ];
}

/**
 * The sommelier with its history (switch `sommelier_conversations`): the list of conversations beside the chat on a
 * desktop (a panel that can be closed), behind a button in a sheet on a phone. It decides which conversation is
 * open; the chat itself is the one of before, told which conversation it is.
 *
 * The address carries the open conversation (`?c=`), so a reload, a shared tab or the back button opens the same
 * one. An id that is not the person's own shows "no longer there": the server answers the same for every reason.
 */
export function SommelierHistory({
  person,
  household,
  list: initialList,
  conversation,
  requested,
  children,
}: {
  /** Whose history: the signed-in person. */
  person: string;
  /** The household the page was drawn for (the person's active one then); null when the page could not say. */
  household: string | null;
  /** The first page of the list, read with the page; left out when it could not be. */
  list: SommelierConversationList | undefined;
  /** The conversation the address named, read with the page. */
  conversation: SommelierConversationPage | undefined;
  /** The id in the address, if any. */
  requested: string | undefined;
  children: (thread: ChatThread) => ReactNode;
}) {
  const t = useTranslations("sommelier.history");
  const te = useTranslations();
  const toast = useToast();
  const client = useQueryClient();
  const router = useRouter();
  const keys = useMemo(() => historyKeys(person, household), [person, household]);
  const list = useConversationList(keys, initialList);
  const active = useActive(keys, () => (isUuid(requested) ? opened(requested) : newDraft()));

  // Only this person's history in this household is held: what another person, or another household, left in the
  // cache (a switch on another device, then this page drawn again) goes.
  useEffect(() => {
    client.removeQueries(otherScopes(keys));
  }, [client, keys]);
  // The list came back for another household than the page was drawn for: the household was changed on another
  // device. The page is drawn again for that one (its history is held under its own name); until then nothing of
  // this list is offered.
  const readIn = listHousehold(list.data);
  const movedHere = household !== null && readIn !== null && readIn !== household;
  useEffect(() => {
    if (movedHere) router.refresh();
  }, [movedHere, router]);

  // A request of this history refused because the screen no longer shows the right one: the household changed
  // elsewhere (409), or the person is no longer a member (403). Held for this scope only: drawn again for another,
  // it starts afresh.
  const [lost, setLost] = useState<{ scope: string; loss: ScopeLoss; error: unknown } | null>(null);
  const loss = lost?.scope === keys.scope ? lost.loss : null;
  const lose = useCallback(
    (error: unknown) => {
      const found = scopeLoss(error);
      if (found)
        setLost((now) =>
          now?.scope === keys.scope ? now : { scope: keys.scope, loss: found, error },
        );
      return found !== null;
    },
    [keys.scope],
  );
  // Every reading and change of this history is watched for it: the list, a later page, a search, a conversation.
  useEffect(() => {
    const ours = (key: QueryKey) =>
      key[0] === HISTORY_ROOT[0] && key[1] === HISTORY_ROOT[1] && key[2] === keys.scope;
    const queries = client.getQueryCache().subscribe((event) => {
      if (event.type === "updated" && event.action.type === "error" && ours(event.query.queryKey))
        lose(event.action.error);
    });
    const mutations = client.getMutationCache().subscribe((event) => {
      if (
        event.type === "updated" &&
        event.action.type === "error" &&
        event.mutation.options.meta?.historyScope === keys.scope
      )
        lose(event.action.error);
    });
    return () => {
      queries();
      mutations();
    };
  }, [client, keys.scope, lose]);
  // Then: what is on its way is cancelled (its answers are dropped); for someone no longer a member, everything of
  // that household is cleared from the screen first and they are told; and the page is drawn again for the household
  // that is active now (or none).
  useEffect(() => {
    if (!loss) return;
    let live = true;
    void (async () => {
      if (loss === "member") {
        await forgetScope(client, keys);
        toast.show(
          errorMessage(lost?.error, (k) => te(k), ERROR_MESSAGES),
          { tone: "error" },
        );
      } else await client.cancelQueries({ queryKey: keys.root });
      if (live) router.refresh();
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per loss of this scope
  }, [loss, keys.scope]);
  const moved = movedHere || loss !== null;
  // A fresh reading of the list no longer has a conversation the screen holds a copy of: deleted on another device,
  // or past its time. The copy goes; the open one is read again, and says it is gone if it is.
  const fetching = list.isFetching;
  const wasFetching = useRef(false);
  useEffect(() => {
    const done = wasFetching.current && !fetching;
    wasFetching.current = fetching;
    if (!done || moved || list.status !== "success") return;
    const listed = new Set(allConversations(list.data).map((c) => c.id));
    const { stale } = staleThreads(client, keys, listed, active.id);
    if (stale && active.id)
      void client.invalidateQueries({ queryKey: keys.thread(active.id), exact: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per reading of the list, when it is done
  }, [fetching]);
  const [panelOpen, setPanelOpen] = usePanelOpen();
  const [sheetOpen, setSheetOpen] = useState(false);
  const panelId = useId();
  const asking = useChatAsking();

  // The address and the open conversation are kept the same: the address decides on arrival, the screen after.
  // On arrival it is the browser's own address that is read, not the one the page was drawn for: the back button
  // returns to the conversation that was open last, which is what this screen wrote there. The router's view of
  // the address is watched too, so a tap on the sommelier's own tab (the address without a conversation) is
  // answered by writing the open conversation back.
  const address = useSearchParams().toString();
  const arrived = useRef(false);
  useEffect(() => {
    if (!arrived.current) {
      arrived.current = true;
      const named = new URLSearchParams(window.location.search).get("c");
      if (isUuid(named) && active.id !== named) {
        setActive(client, keys, opened(named));
        return;
      }
    }
    const want = active.id ? `?c=${active.id}` : "";
    if (window.location.search !== want)
      window.history.replaceState(null, "", `${window.location.pathname}${want}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the address follows the open conversation only
  }, [active.id, address]);

  const conversations = allConversations(list.data);
  const summary = conversations.find((c) => c.id === active.id);
  // The conversation a question is on its way in (it cannot be deleted under that question): read from the turns
  // themselves, so one the list's loaded pages do not hold is found as well.
  const busyId = asking ? waitingSlot(client, keys) : null;

  // Hiding and showing the panel leaves the keyboard on the button that undoes it.
  const showButton = useRef<HTMLButtonElement>(null);
  const hideButton = useRef<HTMLButtonElement>(null);
  const togglePanel = (next: boolean) => {
    setPanelOpen(next);
    window.setTimeout(() => (next ? hideButton : showButton).current?.focus(), 0);
  };

  const focusQuestion = () =>
    // After the sheet has closed and the chat is drawn.
    window.setTimeout(() => document.getElementById("sommelier-question")?.focus(), 0);
  const open = (id: string) => {
    setSheetOpen(false);
    if (active.id !== id) setActive(client, keys, opened(id));
  };
  const startNew = () => {
    setSheetOpen(false);
    // Already a conversation without a question: it is the new one.
    const empty =
      active.id === null &&
      (client.getQueryData<ThreadState>(keys.thread(slotOf(active)))?.turns.length ?? 0) === 0;
    if (!empty) setActive(client, keys, newDraft());
    focusQuestion();
  };

  const panel = (variant: "aside" | "sheet") => (
    <HistoryPanel
      keys={keys}
      list={list}
      moved={moved}
      activeId={active.id}
      busyId={busyId}
      busy={asking}
      onOpen={open}
      onNew={startNew}
      onOpenDeleted={focusQuestion}
      variant={variant}
    />
  );
  const iconButton = buttonStyles({ variant: "secondary", size: "icon" });

  const actions = (
    <div className="flex items-center gap-2">
      {/* A phone and a tablet: the history is a sheet. */}
      <button
        type="button"
        aria-label={t("open")}
        aria-haspopup="dialog"
        onClick={() => setSheetOpen(true)}
        data-testid="history-open"
        className={cn(iconButton, "lg:hidden")}
      >
        <ClockIcon size={20} />
      </button>
      {/* A desktop: the panel beside the chat, opened again from here once it was closed. */}
      {!panelOpen && (
        <button
          type="button"
          aria-label={t("show")}
          aria-expanded={false}
          aria-controls={panelId}
          ref={showButton}
          onClick={() => togglePanel(true)}
          data-testid="history-show"
          className={cn(iconButton, "max-lg:hidden")}
        >
          <ClockIcon size={20} />
        </button>
      )}
      <button
        type="button"
        aria-label={t("new")}
        onClick={startNew}
        data-testid="history-new-top"
        className={cn(iconButton, panelOpen && "lg:hidden")}
      >
        <PlusIcon size={20} />
      </button>
    </div>
  );

  return (
    <div
      className={cn(
        // The page's own foot is taken back on a desktop: the chat's question box is the foot here.
        "lg:-mb-16 lg:grid lg:items-start lg:gap-6",
        panelOpen ? "lg:grid-cols-[17.5rem_minmax(0,1fr)]" : "lg:grid-cols-[minmax(0,1fr)]",
      )}
    >
      <aside
        id={panelId}
        aria-label={t("title")}
        hidden={!panelOpen}
        className={cn(
          "max-lg:hidden",
          // Beside the chat for the whole height of the window: the list scrolls in it, the page under it.
          panelOpen &&
            "lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-r lg:border-hairline lg:pb-4 lg:pt-8 lg:pr-5",
        )}
      >
        <div className="mb-4 flex shrink-0 items-center justify-between gap-2">
          <h2 className="font-display text-title text-ink">{t("title")}</h2>
          <button
            type="button"
            aria-label={t("hide")}
            aria-expanded
            aria-controls={panelId}
            ref={hideButton}
            onClick={() => togglePanel(false)}
            data-testid="history-hide"
            className={buttonStyles({ variant: "ghost", size: "icon-sm" })}
          >
            <PanelIcon />
          </button>
        </div>
        {panelOpen && panel("aside")}
      </aside>

      <div className="min-w-0">
        {children({
          keys,
          active,
          initial: conversation,
          knownActivity: summary?.lastActivityAt,
          // The list's row when it is loaded; otherwise the title the conversation itself was read with.
          title:
            summary?.title ??
            (active.id
              ? client.getQueryData<ThreadState>(keys.thread(active.id))?.title
              : undefined),
          actions,
          onNew: startNew,
          recent: moved ? [] : conversations.slice(0, 3),
          onOpen: open,
          lose,
        })}
      </div>

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={t("title")}>
        {/* Drawn only while it is open: one list in the page at a time. Its height is the sheet's, so the list
            scrolls inside it and "new conversation" and search stay in reach. */}
        {sheetOpen && <div className="flex h-[70dvh] flex-col md:h-[60dvh]">{panel("sheet")}</div>}
      </Sheet>
    </div>
  );
}

/** A panel with its side marked: the button that closes the history. */
function PanelIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
      <path d="M9.5 4.5v15" />
    </svg>
  );
}
