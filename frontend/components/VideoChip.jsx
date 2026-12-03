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

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowSquareOut, Play, X } from "@phosphor-icons/react";
import Dialog from "./ui/Dialog";
import IconButton from "./ui/IconButton";
import Heading from "./ui/Heading";
import { trackEvent } from "@/lib/analytics";

const CHIP =
  "tap-area inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-sm font-label-md text-white shadow-lg hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark";

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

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
  const titleId = useId();
  if (!video) return null;
  const provider = t(`video_provider_${video.provider}`);
  const track = () => trackEvent("video_click", { provider: video.provider });

  if (!video.plays_in_page || !YT_ID.test(video.id)) {
    return (
      // eslint-disable-next-line design-system/no-html-anchor -- an outside Instagram / Facebook video in a new tab; ui/Link is the locale router's Link
      <a
        href={video.url}
        target="_blank"
        rel="noopener noreferrer"
        onClick={track}
        aria-label={t("video_external_aria", { name: producerName, provider })}
        className={`${CHIP} ${className}`}
        data-testid="video-chip"
        data-provider={video.provider}
      >
        <Play size={16} weight="fill" aria-hidden="true" />
        {t("video_chip")}
        <ArrowSquareOut size={14} aria-hidden="true" />
      </a>
    );
  }

  return (
    <>
      {/* eslint-disable-next-line design-system/no-html-button -- a chip over the cover photo (dark scrim, white text); ui/Button has no on-photo look */}
      <button
        type="button"
        onClick={() => {
          track();
          setOpen(true);
        }}
        aria-label={t("video_open_aria", { name: producerName })}
        className={`${CHIP} ${className}`}
        data-testid="video-chip"
        data-provider={video.provider}
      >
        <Play size={16} weight="fill" aria-hidden="true" />
        {t("video_chip")}
      </button>
      {open && (
        <Dialog onClose={() => setOpen(false)} labelledBy={titleId} size="lg" className="!p-0 !max-w-3xl overflow-hidden" testId="video-dialog">
          <div className="flex items-center justify-between gap-3 p-3">
            <Heading level={2} variant="sans" size={4} id={titleId}>
              {t("video_dialog_title", { name: producerName })}
            </Heading>
            <IconButton
              label={t("video_close")}
              onClick={() => setOpen(false)}
              className="w-9 h-9 rounded-full inline-flex items-center justify-center hover:bg-background-alt"
              data-autofocus
            >
              <X size={20} aria-hidden="true" />
            </IconButton>
          </div>
          <div className="aspect-video w-full bg-black">
            <iframe
              src={youtubeEmbedSrc(video.id)}
              title={t("video_dialog_title", { name: producerName })}
              className="w-full h-full"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
              data-testid="video-iframe"
            />
          </div>
        </Dialog>
      )}
    </>
  );
}
