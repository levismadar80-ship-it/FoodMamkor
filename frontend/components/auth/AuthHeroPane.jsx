// @ts-check
/**
 * Module:   AuthHeroPane
 * Purpose:  The photo pane of the account pages' split layout (/login,
 *           /register, AuthSplitLayout for /forgot-password and
 *           /reset-password): photo, green scrim, «טרי · מקומי · מהמקור».
 *           Hidden below lg, the second grid column from lg up.
 *
 *           ALWAYS render it AFTER the form pane in the DOM (MEH-4417). The
 *           grid then places it by source order. It used to come first and be
 *           moved behind the form with `lg:order-2`; a frame painted while
 *           the HTML was still arriving drew it alone in the form's column,
 *           and it jumped 720 px when the form arrived (CLS 0.400 on
 *           /forgot-password, desktop).
 *
 * Props:    src (an optimizeCloudinary URL), sizes, priority, testId, mark
 *           (the SeedMark that closes the line, MEH-3676: /login, /register).
 * Does NOT: decide its column; the parent grid and the DOM order do.
 */
"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import SeedMark from "@/components/brand/SeedMark";

const HERO_MARK_PX = 40;

/** @param {{ src: string, sizes?: string, priority?: boolean, testId?: string, mark?: boolean }} props */
export default function AuthHeroPane({
  src,
  // Hidden below lg; a sizes list needs a default, and 1px keeps any fetch
  // below lg (a `priority` preload too) to the smallest variant.
  sizes = "(min-width: 1024px) 50vw, 1px",
  priority = false,
  testId,
  mark = false,
}) {
  const t = useTranslations("auth.login");
  return (
    <div className="relative hidden lg:block overflow-hidden" data-testid={testId}>
      <Image src={src} alt="" fill priority={priority} sizes={sizes} className="object-cover" />
      {/* scrim — keeps the overlay AA-readable over any part of the photo */}
      <div
        className="absolute inset-0 bg-gradient-to-t from-green-900/90 via-green-900/30 to-transparent"
        aria-hidden="true"
      />
      <div className="absolute inset-x-0 bottom-0 p-6 lg:p-10">
        <p
          className={`font-headline-display font-black text-2xl lg:text-4xl leading-tight text-green-50${
            mark ? " flex flex-wrap items-center gap-3" : ""
          }`}
        >
          {t("hero_overlay")}
          {mark && <SeedMark size={HERO_MARK_PX} variant="dark" className="shrink-0" />}
        </p>
      </div>
    </div>
  );
}
