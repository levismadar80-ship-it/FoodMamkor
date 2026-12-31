// @ts-check
"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import {
  clearFavoritesStripHint,
  ensureFavoritesLoaded,
  favoriteIdsAtLoad,
  getFavoriteProducers,
  hadFavoritesLastVisit,
  isFavoritesLoaded,
  subscribeFavorites,
} from "@/lib/favorites-cache";

// Server render has no localStorage; read the hint before the first paint.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * MEH-2724 — the signed-in user's favorited producers for the homepage
 * «המועדפים שלכם» strip, newest saved first. Reads the shared favorites cache
 * (one GET /users/me/favorites per session, the same request the hearts
 * already make) and re-reads on every heart change. Signed out → [].
 *
 * MEH-2743 — `reserve`: true while the list is still loading for a browser
 * whose user had favorites last visit, so the strip's height is held and the
 * page below does not jump down when the cards arrive.
 *
 * `idsAtLoad`: see favoriteIdsAtLoad(). There from the first render on Back, so
 * the row that leaves them out does not change after it is drawn.
 */
export function useFavoriteProducers() {
  const { user, loading } = useAuth();
  const [items, setItems] = useState([]);
  const [hint, setHint] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [idsAtLoad, setIdsAtLoad] = useState(favoriteIdsAtLoad);

  useIsomorphicLayoutEffect(() => {
    setHint(hadFavoritesLastVisit());
  }, []);

  // Signed out: no cards. Auth finished and nobody is signed in
  // (expired/revoked token): drop the hint too, so this visit does not hold
  // an empty strip. Reset during render, not in the effect below
  // (react-hooks/set-state-in-effect); the stored hint is cleared there.
  if (!user && (items.length > 0 || loaded)) {
    setItems([]);
    setIdsAtLoad([]);
    setLoaded(false);
  }
  if (!user && !loading && hint) setHint(false);

  useEffect(() => {
    if (!user) {
      // ...and the next visit does not hold an empty strip and then collapse.
      if (!loading) clearFavoritesStripHint();
      return;
    }
    let alive = true;
    const read = () => {
      if (!alive) return;
      setLoaded(isFavoritesLoaded());
      setIdsAtLoad(favoriteIdsAtLoad());
      const next = getFavoriteProducers();
      // Skip the re-render when the same cards are in the same order (every
      // heart tap anywhere notifies).
      setItems((prev) =>
        prev.length === next.length && prev.every((p, i) => p.id === next[i].id) ? prev : next,
      );
    };
    ensureFavoritesLoaded().then(read);
    const unsub = subscribeFavorites(read);
    return () => {
      alive = false;
      unsub();
    };
  }, [user, loading]);

  const reserve = hint && items.length === 0 && (loading || (Boolean(user) && !loaded));
  return { items, reserve, idsAtLoad };
}
