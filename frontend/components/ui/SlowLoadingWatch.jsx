// @ts-check
"use client";

/**
 * Module:   ui/SlowLoadingWatch
 * Purpose:  Drawn inside a loader that has no hook of its own: when the element
 *           around it has been in view for 6 seconds, the site says so
 *           (lib/slow-loading.js). It draws nothing.
 * Does NOT: belong in a strip the page can do without; those stay quiet.
 * Used by:  Skeleton.jsx (`<SkeletonBlock watch>`), ui/Button.jsx, ui/Pressable.jsx.
 * History:  MEH-4316 (creation, 27/12/2026).
 */
import { useSlowLoading } from "@/lib/slow-loading";

/** @param {{ kind?: import("@/lib/slow-loading").SlowKind }} props */
export default function SlowLoadingWatch({ kind = "page" }) {
  const watchedRef = useSlowLoading(true, kind);
  return (
    <span
      hidden
      ref={(span) => {
        watchedRef.current = span?.parentElement ?? null;
      }}
    />
  );
}
