"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { WINES, type ProtoWine } from "./data";

/**
 * The prototypes' made-up cellar while you click through them: open a bottle on the wine page and Home counts one
 * less, add a scanned bottle and the cellar shows it. It lives in memory only; a reload brings the first state back.
 * Nothing is sent anywhere.
 */
export interface ProtoEvent {
  id: number;
  wineId: string;
  title: string;
  meta: string;
}

interface Store {
  wines: readonly ProtoWine[];
  events: readonly ProtoEvent[];
  toggleFavourite: (id: string) => void;
  openBottles: (id: string, count: number) => void;
  rate: (id: string, score: number | null) => void;
  add: (wine: ProtoWine) => void;
  place: (id: string, place: NonNullable<ProtoWine["place"]>) => void;
}

const StoreContext = createContext<Store | null>(null);

export function ProtoStoreProvider({ children }: { children: ReactNode }) {
  const [wines, setWines] = useState<readonly ProtoWine[]>(WINES);
  const [events, setEvents] = useState<readonly ProtoEvent[]>([]);

  const change = useCallback(
    (id: string, next: (wine: ProtoWine) => ProtoWine) =>
      setWines((all) => all.map((w) => (w.id === id ? next(w) : w))),
    [],
  );
  const log = useCallback(
    (wineId: string, title: string, meta: string) =>
      setEvents((all) => [{ id: all.length + 1, wineId, title, meta }, ...all]),
    [],
  );

  const store = useMemo<Store>(
    () => ({
      wines,
      events,
      toggleFavourite: (id) => change(id, (w) => ({ ...w, favourite: !w.favourite })),
      openBottles: (id, count) => {
        change(id, (w) => ({ ...w, bottles: Math.max(0, w.bottles - count) }));
        log(
          id,
          count === 1 ? "Eén fles geopend" : `${count} flessen geopend`,
          "Zojuist · in dit prototype",
        );
      },
      rate: (id, score) => change(id, (w) => ({ ...w, rating: score })),
      add: (wine) => {
        setWines((all) =>
          all.some((w) => w.id === wine.id)
            ? all.map((w) => (w.id === wine.id ? { ...w, bottles: w.bottles + wine.bottles } : w))
            : [wine, ...all],
        );
        log(
          wine.id,
          wine.bottles === 1 ? "Eén fles toegevoegd" : `${wine.bottles} flessen toegevoegd`,
          "Zojuist · gescand in dit prototype",
        );
      },
      place: (id, place) => change(id, (w) => ({ ...w, place })),
    }),
    [wines, events, change, log],
  );

  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useProtoStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useProtoStore must be used inside <ProtoStoreProvider>");
  return store;
}
