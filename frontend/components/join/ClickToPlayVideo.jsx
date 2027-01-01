"use client";
// @ts-check
/**
 * Module:   ClickToPlayVideo
 * Purpose:  A video that waits for a tap under one round play button. The
 *           browser's own bar appears only once it plays: before that it lay
 *           over the filmed page and hid its rating and town (design review, 30/12/2026).
 *           Nothing is downloaded before the tap.
 * Related:  components/join/JoinFeatures.jsx (the muted clips that play by themselves).
 */
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Play } from "@phosphor-icons/react";
import IconButton from "@/components/ui/IconButton";

/** @param {{ src: string, poster?: string, width: number, height: number, ariaLabel: string }} props */
export default function ClickToPlayVideo({ src, poster, width, height, ariaLabel }) {
  const t = useTranslations("join.features");
  const video = useRef(/** @type {HTMLVideoElement | null} */ (null));
  const [started, setStarted] = useState(false);
  const start = () => {
    setStarted(true);
    // Refused or failed: the bar is there by now, with its own play button.
    video.current?.play()?.catch(() => { /* refused or failed: the bar is there by now, with its own play button */ });
    video.current?.focus();
  };
  return (
    <div className="relative h-full w-full">
      <video
        ref={video}
        className="h-full w-full object-cover"
        src={src}
        poster={poster}
        width={width}
        height={height}
        aria-label={ariaLabel}
        controls={started}
        tabIndex={started ? 0 : -1}
        playsInline
        preload="none"
      />
      {!started && (
        <IconButton
          label={t("play")}
          onClick={start}
          data-testid="join-video-play"
          className="absolute inset-0 m-auto inline-flex h-16 w-16 items-center justify-center rounded-full bg-background/90 text-primary shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Play size={32} weight="fill" aria-hidden="true" />
        </IconButton>
      )}
    </div>
  );
}
