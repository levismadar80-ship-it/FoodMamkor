// @ts-check
"use client";

import { useState } from "react";
import Image from "next/image";
import Seed from "@/components/brand/Seed";
import { seedColorFor } from "@/lib/brand-seeds";
import { optimizeCloudinary } from "@/lib/cloudinary";
import { softPhoto } from "@/lib/soft-photo";

/**
 * ImageWithFallback — drop-in replacement for next/image that gracefully
 * falls back to a warm branded placeholder when the source is missing or
 * fails to load. Also auto-optimizes Cloudinary URLs (f_auto,q_auto).
 *
 * Props match next/image; `fill` and fixed sizes both supported.
 *
 * @param {{
 *   src?: string,
 *   alt?: string,
 *   fill?: boolean,
 *   width?: number,
 *   height?: number,
 *   sizes?: string,
 *   className?: string,
 *   style?: import("react").CSSProperties,
 *   priority?: boolean,
 *   aspectRatio?: string,
 *   optimizeWidth?: number,
 *   seedKey?: string | number,
 *   [key: string]: unknown,
 * }} props — every other prop is forwarded to next/image.
 */
export default function ImageWithFallback({
  src,
  alt = "",
  fill,
  width,
  height,
  sizes,
  className = "",
  style,
  priority,
  aspectRatio, // MEH-1229: optional per-surface crop ratio (from IMAGE_RATIOS)
  optimizeWidth, // MEH-1229: optional Cloudinary width cap (distinct from layout `width`)
  seedKey, // MEH-2833: what the fallback seed's colour is fixed to (e.g. producer.id)
  ...rest
}) {
  const optimized = optimizeCloudinary(src, { aspectRatio, width: optimizeWidth });
  // The URL that failed to load. A new src (gallery navigation etc.) is a
  // new URL, so the error resets by itself — MEH-4467: derived, where an
  // effect used to reset it one render late (one frame of the old fallback).
  const [failedUrl, setFailedUrl] = useState(/** @type {string | null} */ (null));
  const error = failedUrl !== null && failedUrl === optimized;

  if (error || !optimized) {
    return (
      <div
        aria-label={alt}
        role="img"
        // A hidden carousel neighbour stays hidden when its photo failed.
        aria-hidden={/** @type {boolean | "true" | "false" | undefined} */ (rest["aria-hidden"])}
        // MEH-2833 (seed layer): sand (background-alt) + one seed, no text —
        // this slot has no name. Replaces the MEH-1400 green-50 + leaf tile.
        className={`flex items-center justify-center overflow-hidden bg-background-alt ${className}`}
        style={{
          width: fill ? "100%" : width,
          height: fill ? "100%" : height,
          position: fill ? "absolute" : "relative",
          inset: fill ? 0 : undefined,
          ...style,
        }}
      >
        <Seed
          // The colour follows seedKey when the caller gives one (a business
          // keeps "its" colour); else the image URL, else the alt text — never
          // the alt first, which is often a shared translated string.
          color={seedColorFor(seedKey ?? (src || alt)).fill}
          size={40}
          rotate={-36}
          highlight
          className="h-1/2 w-auto max-h-[60px]"
        />
      </div>
    );
  }

  // The photo a page is measured by shows as soon as it can (LCP).
  const urgent = priority || rest.preload || rest.loading === "eager" || rest.fetchPriority === "high";
  return (
    <Image
      ref={urgent ? undefined : softPhoto}
      src={optimized}
      alt={alt}
      fill={fill}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      sizes={sizes}
      className={className}
      style={style}
      priority={priority}
      onError={() => setFailedUrl(optimized)}
      {...rest}
    />
  );
}
