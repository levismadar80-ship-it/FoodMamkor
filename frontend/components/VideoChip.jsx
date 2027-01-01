// @ts-check
"use client";

/**
 * Module:   VideoChip
 * Purpose:  The «סרטון» chip on a business page's cover (MEH-339). A YouTube
 *           video opens in a dialog and plays in the page; an Instagram or
 *           Facebook video opens in its own app or a new tab.
 * Touches:  youtube-nocookie.com — ONLY after the visitor taps the chip. The
 *           page before the tap loads nothing from YouTube or Meta (the cover
 *           photo is our own), held by e2e/flows/62-producer-video.spec.ts.
 * Does NOT: decide which video is public (backend Producer.video), or load
 *           any Meta script (phase 2, a separate sub-domain, MEH-339).
 * Related:  components/ImageGallery.jsx (where it sits), next.config.js
 *           frame-src (youtube-nocookie only), lib/analytics.js trackEvent.
 * History:  MEH-339 (creation, 04/12/2026).
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";
import useBackCloses from "@/lib/use-back-closes";
import { acquireScrollLock } from "@/lib/scroll-lock";
import { OVERLAY_CONTROL_CLS } from "./ui/overlay-icon-button";
import { useTranslations } from "next-intl";
import { ArrowSquareOut, Play, X } from "@phosphor-icons/react";
import IconButton from "./ui/IconButton";
import ExternalLink from "./ui/ExternalLink";
import Pressable from "./ui/Pressable";
import { trackEvent } from "@/lib/analytics";

const CHIP =
  "tap-area inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-sm font-label-md text-white shadow-lg hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark";

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The same dark screen as a photo at full size (Lightbox.jsx). The X stands in a
 * row of its own above the player: YouTube allows nothing over it.
 * @param {{ title: string, closeLabel: string, src: string, onClose: () => void }} props
 */
function VideoWindow({ title, closeLabel, src, onClose }) {
  const ref = useRef(null);
  useDialogFocus(ref, true);
  useDialogEscape(true, onClose);
  useBackCloses(true, onClose);
  useEffect(() => acquireScrollLock(document.body), []);
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="video-dialog"
      className="fixed inset-0 z-modal flex flex-col bg-black pb-[env(safe-area-inset-bottom)] enter-scrim"
    >
      <div className="flex shrink-0 justify-end p-4">
        <IconButton label={closeLabel} onClick={onClose} data-autofocus className={`h-11 w-11 ${OVERLAY_CONTROL_CLS}`}>
          <X size={24} weight="bold" aria-hidden="true" />
        </IconButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center pb-4">
        {/* 9rem: the X's row, the name and the padding; a phone on its side shows all of the video. */}
        <div className="w-[min(100%,64rem,calc((100dvh-9rem)*16/9))]">
          <iframe
            src={src}
            title={title}
            className="block aspect-video w-full"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            data-testid="video-iframe"
          />
          <p className="m-0 px-4 pt-3 text-base font-medium text-white">{title}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** @param {string} id @param {{ autoplay?: boolean }} [opts] */
export function youtubeEmbedSrc(id, { autoplay = true } = {}) {
  // youtube-nocookie = YouTube's privacy-enhanced mode; rel=0 keeps the end
  // screen on this channel's videos. autoplay: the tap was the visitor's.
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=${autoplay ? 1 : 0}&rel=0&playsinline=1`;
}

/**
 * @param {{
 *   video: { provider: string, id: string, url: string, plays_in_page: boolean } | null | undefined,
 *   producerName?: string,
 *   className?: string,
 * }} props
 */
export default function VideoChip({ video, producerName = "", className = "" }) {
  const t = useTranslations("gallery");
  const [open, setOpen] = useState(false);
  if (!video) return null;
  const provider = t(`video_provider_${video.provider}`);
  const track = () => trackEvent("video_click", { provider: video.provider });

  if (!video.plays_in_page || !YT_ID.test(video.id)) {
    return (
      <ExternalLink
        href={video.url}
        newTab
        hint={false} // the label says it
        onClick={track}
        aria-label={t("video_external_aria", { name: producerName, provider })}
        className={`${CHIP} ${className}`}
        data-testid="video-chip"
        data-provider={video.provider}
      >
        <Play size={16} weight="fill" aria-hidden="true" />
        {t("video_chip")}
        <ArrowSquareOut size={14} aria-hidden="true" />
      </ExternalLink>
    );
  }

  return (
    <>
      <Pressable
        onClick={() => {
          track();
          setOpen(true);
        }}
        aria-label={t("video_dialog_title", { name: producerName })}
        className={`${CHIP} ${className}`}
        data-testid="video-chip"
        data-provider={video.provider}
      >
        <Play size={16} weight="fill" aria-hidden="true" />
        {t("video_chip")}
      </Pressable>
      {open && (
        <VideoWindow title={t("video_dialog_title", { name: producerName })} closeLabel={t("video_close")} src={youtubeEmbedSrc(video.id)} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
