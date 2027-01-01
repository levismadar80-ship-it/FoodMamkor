// @ts-check
"use client";
/**
 * Module:   window-chunk
 * Purpose:  The lazily loaded code of a window that somebody opens (the order
 *           sheet, the filters, sign-in, a photo). With optionalChunk() a
 *           failed download drew nothing, so the button looked dead, for good:
 *           React keeps the empty answer until the page is loaded again. With a
 *           plain dynamic() the whole page became the error screen. Here the
 *           person is told in a message, the page stays, and the next press
 *           downloads again. While the code is on its way, WindowLoading shows
 *           that the press was heard.
 * Does NOT: suit an add-on nobody asked for (the chat bubble, a mini map):
 *           that stays on lib/optional-chunk.js, silent. Does not hide a module
 *           that loaded and then threw: that still reaches the error boundary.
 * Rules:    render the window only while it is open (`{open && <Sheet …/>}`),
 *           and give it `onClose`: a failed download calls it.
 * Related:  lib/optional-chunk.js, scripts/checks/optional-chunk-guard.sh.
 * History:  MEH-4467 (creation: every button pressed with the network cut).
 *
 * @example
 * const OrderSheet = dynamic(windowChunk(() => import("…"), "OrderSheet"),
 *   { ssr: false, loading: WindowLoading });
 */
import { useEffect, useEffectEvent, useState } from "react";
import { useTranslations } from "next-intl";
import ButtonSpinner from "@/components/ui/ButtonSpinner";
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import { isChunkLoadError } from "@/lib/optional-chunk";
import { errorMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";

/** A small round sign in the middle; it appears only when the wait is felt. */
export function WindowLoading() {
  const t = useTranslations("a11y");
  return (
    <div className="pointer-events-none fixed inset-x-0 top-1/2 z-modal mx-auto w-fit rounded-full bg-surface p-3 text-primary shadow-lg enter-late" role="status" data-testid="window-loading">
      <ButtonSpinner size={28} />
      <SlowLoadingWatch />
      <span className="sr-only">{t("button_loading")}</span>
    </div>
  );
}

/**
 * @template {{ default: import("react").ElementType }} T
 * @param {() => Promise<T>} load  the `() => import("…")` given to dynamic()
 * @param {string} name            for the console line only
 * @returns {() => Promise<T>}
 */
export function windowChunk(load, name) {
  /** Stands in for the window after a failed download, and downloads again each time it is opened. */
  function DownloadAgain(/** @type {any} */ props) {
    const tError = useTranslations("error");
    const [Loaded, setLoaded] = useState(/** @type {{ View: any } | null} */ (null));
    const [broken, setBroken] = useState(/** @type {unknown} */ (null));
    const giveUp = useEffectEvent((/** @type {unknown} */ err) => {
      if (!isChunkLoadError(err)) return setBroken(err);
      console.warn(`[window-chunk] ${name} did not load; the next press tries again.`, err);
      showToast.error(errorMessage(err, tError));
      return props.onClose?.();
    });
    useEffect(() => {
      let live = true;
      load().then(
        (mod) => live && setLoaded({ View: mod.default }),
        (err) => live && giveUp(err),
      );
      return () => {
        live = false;
      };
    }, []);
    if (broken) throw broken;
    return Loaded ? <Loaded.View {...props} /> : <WindowLoading />;
  }

  return () =>
    load().catch((err) => {
      if (!isChunkLoadError(err)) throw err;
      return /** @type {any} */ ({ default: DownloadAgain });
    });
}
