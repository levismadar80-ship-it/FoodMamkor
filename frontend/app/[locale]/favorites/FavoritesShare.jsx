// @ts-check
"use client";

/**
 * Module:   FavoritesShare
 * Purpose:  «שיתוף» in the header of /favorites, and its panel: who sees what,
 *           making the link, sending or copying it, and stopping it (MEH-4783).
 * Touches:  GET / POST / DELETE /users/me/favorites-share.
 * Does NOT: share saved events, experiences and recipes (the panel says so),
 *           or name the owner anywhere the link leads.
 * Related:  app/[locale]/favorites/shared/[token]/page.js (what the link
 *           opens), backend/app/routers/favorites_share.py
 * History:  MEH-4783 (creation, 23/12/2026)
 */

import CloseButton from "@/components/ui/CloseButton";
import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ShareNetwork } from "@phosphor-icons/react";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import CopyButton from "@/components/ui/CopyButton";
import CopyLine from "@/components/ui/CopyLine";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import { routing } from "@/i18n/routing";
import api from "@/lib/api";
import { FavoritesShareSchema } from "@/lib/api-responses";
import { errorMessage } from "@/lib/errors";
import { hasShareSheet, tryNativeShare } from "@/lib/share-link";
import { showToast } from "@/lib/toast";
import { useUserApi } from "@/lib/use-api";

const PATH = "/users/me/favorites-share";
const TITLE_ID = "favorites-share-title";
const LINK_ID = "favorites-share-url";

/** @param {unknown} data @returns {string | null} */
const readToken = (data) => FavoritesShareSchema.parse(data).token ?? null;

/** Refs for what replaces the button just tapped, so focus is not lost with it.
 * @param {HTMLElement | null} node */
const focusHere = (node) => node?.focus();
/** ui/Button takes no ref, so this one sits on the element around it. @param {HTMLElement | null} node */
const focusButton = (node) => node?.querySelector("button")?.focus();

/** @param {string} locale @param {string} token */
function sharedUrl(locale, token) {
  const prefix = locale === routing.defaultLocale ? "" : `/${locale}`;
  return `${window.location.origin}${prefix}/favorites/shared/${token}`;
}

/**
 * The live link: send it, copy it. `fresh` = made just now: the button that
 * made it is gone, so focus moves here and a screen reader hears the link.
 * @param {{ token: string, fresh: boolean, quiet?: boolean }} props
 */
function LiveLink({ token, fresh, quiet }) {
  const t = useTranslations("favorites.share");
  const tShared = useTranslations("favorites.shared");
  const tShare = useTranslations("share");
  const tFollowers = useTranslations("sweep_tail.followers");
  const url = sharedUrl(useLocale(), token);
  // Drawn only after a tap, so there is no server render to disagree with.
  const hasSheet = hasShareSheet();
  const copyLabels = { copy: t("copy"), copied: tShare("copied_toast"), copyFailed: tFollowers("share_error") };
  const send = async () => {
    if ((await tryNativeShare({ text: tShared("og_title"), url })) === "unavailable") {
      showToast.error(t("send_failed"));
    }
  };
  return (
    <div ref={fresh ? focusHere : undefined} tabIndex={-1} role="group" aria-labelledby={LINK_ID} className="space-y-3 focus:outline-none" data-testid="favorites-share-live">
      {hasSheet ? (
        <>
          <CopyLine value={url} testId="favorites-share" labels={copyLabels} className="text-sm" />
          <Button size="sm" variant={quiet ? "outlined" : "primary"} onClick={send} data-testid="favorites-share-send">
            {t("send")}
          </Button>
        </>
      ) : (
        <>
          {/* The link opens the list to whoever holds it: keep it out of Clarity's recordings. */}
          <p id={LINK_ID} dir="ltr" data-clarity-mask="true" className="[overflow-wrap:anywhere] rounded-md bg-background p-2 text-sm text-text">
            {url}
          </p>
          {/* No share sheet: copying is the only thing to do here, so it keeps its word. */}
          <CopyButton value={url} testId="favorites-share" variant={quiet ? "outlined" : "primary"} describedBy={LINK_ID} labels={copyLabels} />
        </>
      )}
    </div>
  );
}

/**
 * Stopping cannot be undone (a new share is a new link), so it asks once.
 * @param {{ busy: boolean, stop: () => void, asking: boolean | null, setAsking: (v: boolean) => void }} props
 */
function StopShare({ busy, stop, asking, setAsking }) {
  const t = useTranslations("favorites.share");
  if (!asking) {
    return (
      <div ref={asking === false ? focusButton : undefined}>
        <Button variant="text" size="sm" onClick={() => setAsking(true)} data-testid="favorites-share-stop">
          {t("stop")}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2" role="group" aria-labelledby="favorites-share-stop-note">
      <p id="favorites-share-stop-note" className="text-sm text-text">{t("stop_note")}</p>
      <div ref={focusButton}>
        <ActionRow>
          {/* First, where «הפסקת השיתוף» just was: a double tap must not stop the link. */}
          <Button variant="outlined" size="sm" onClick={() => setAsking(false)}>{t("cancel")}</Button>
          <Button variant="danger" size="sm" onClick={stop} loading={busy} data-testid="favorites-share-stop-confirm">
            {t("stop")}
          </Button>
        </ActionRow>
      </div>
    </div>
  );
}

/** Stopping with nothing saved takes the opener away: focus goes to the page. */
const mainContent = () => document.getElementById("main-content");

/**
 * The live link and its way off. While «stop sharing?» is open, its red button
 * is the only filled one.
 * @param {{ token: string, fresh: boolean, busy: boolean, stop: () => void }} props
 */
function LiveShare({ token, fresh, busy, stop }) {
  // null = not asked yet; false = «ביטול», which gives the focus back to the button.
  const [asking, setAsking] = useState(/** @type {boolean | null} */ (null));
  return (
    <>
      <LiveLink token={token} fresh={fresh} quiet={Boolean(asking)} />
      <StopShare busy={busy} stop={stop} asking={asking} setAsking={setAsking} />
    </>
  );
}

/** @param {{ count: number }} props  businesses saved right now */
export default function FavoritesShare({ count }) {
  const t = useTranslations("favorites.share");
  const tShare = useTranslations("share");
  const tCommon = useTranslations("common.aria");
  const tError = useTranslations("error");
  const { data: token, error, isValidating, mutate } = useUserApi(PATH, { transform: readToken, view: "token" });
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(/** @type {string | null} */ (null));
  const shown = useRef(false);

  // Nothing to share, and no live link to stop. A state that failed to load may
  // hide a live link, so the button stays and the panel offers a retry.
  if (!open && count === 0 && !token && !error) return null;

  const show = () => {
    shown.current = true;
    setOpen(true);
  };
  const close = () => {
    shown.current = false;
    setOpen(false);
    setFailure(null);
    setFresh(false);
  };

  /** @param {() => Promise<void>} work */
  const run = async (work) => {
    setBusy(true);
    setFailure(null);
    try {
      await work();
    } catch (err) {
      const text = errorMessage(err, tError);
      // Closed meanwhile: say it where it is seen, or a live link reads as stopped.
      if (shown.current) setFailure(text);
      else showToast.error(text);
    } finally {
      setBusy(false);
    }
  };
  // The retry button goes away with the answer: `fresh` moves focus to what replaces it.
  const retry = () => {
    setFresh(true);
    mutate();
  };
  const start = () => run(async () => {
    const made = readToken((await api.post(PATH)).data);
    setFresh(true);
    await mutate(made, { revalidate: false });
  });
  const stop = () => run(async () => {
    await api.delete(PATH);
    await mutate(null, { revalidate: false });
    close();
    showToast.success(t("stopped"));
  });

  return (
    <>
      <Button
        variant="outlined"
        size="sm"
        onClick={show}
        aria-haspopup="dialog"
        leadingIcon={<ShareNetwork size={18} aria-hidden="true" />}
        data-testid="favorites-share-open"
      >
        {tShare("quiet_label")}
      </Button>
      <Dialog open={open} onClose={close} labelledBy={TITLE_ID} title={t("title")} titleEnd={<CloseButton label={tCommon("close")} onClick={close} />} fallbackFocus={mainContent} mobileSheet testId="favorites-share-panel">
        <div className="space-y-4">
          {token === undefined ? (
            error && !isValidating ? (
              <div className="space-y-2">
                <InlineMessage>{tError("generic")}</InlineMessage>
                <Button variant="outlined" size="sm" onClick={retry} data-testid="favorites-share-retry">{tError("retry")}</Button>
              </div>
            ) : (
              <Button size="sm" loading>{t("create")}</Button>
            )
          ) : (
            <>
              <p className="text-pretty text-base text-text">{token ? t("intro_live") : t("intro")}</p>
              <p className="text-pretty text-sm text-fg-muted">{t("scope")}</p>
              {token ? (
                <LiveShare token={token} fresh={fresh} busy={busy} stop={stop} />
              ) : (
                <div ref={fresh ? focusButton : undefined}>
                  <Button onClick={start} loading={busy} data-testid="favorites-share-create">{t("create")}</Button>
                </div>
              )}
              {failure && <InlineMessage>{failure}</InlineMessage>}
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}
