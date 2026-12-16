// @ts-check
"use client";

import AuthHeroPane from "@/components/auth/AuthHeroPane";
import { optimizeCloudinary } from "@/lib/cloudinary";
import PageTitle from "@/components/ui/PageTitle";

/**
 * Module:   AuthSplitLayout
 * Purpose:  The account-page template /login set (MEH-788 split editorial,
 *           MEH-839 "Two Doors" open form on cream, MEH-2397 no image band on
 *           phones): form pane at the inline-start, photo pane with the
 *           «טרי · מקומי · מהמקור» overlay at the inline-end from lg up only.
 *           MEH-2568 moves /forgot-password and /reset-password onto it — they
 *           were a white card with a leaf badge, a third look for the same
 *           family of pages.
 *
 * Props:    title (h1), subtitle, children (the form), testIds, heroSrc
 *           (defaults to the /login photo).
 * Does NOT: own any form logic or copy beyond the shared overlay key.
 */
const DEFAULT_HERO =
  "https://res.cloudinary.com/dfzpscjks/image/upload/v1781201314/login/hero-produce-crate.jpg";

/** @param {{ title?: import("react").ReactNode, subtitle?: import("react").ReactNode, children?: import("react").ReactNode, heroSrc?: string, testId?: string }} props */
export default function AuthSplitLayout({
  title,
  subtitle,
  children,
  heroSrc = DEFAULT_HERO,
  testId,
}) {
  return (
    <div
      className="min-h-[calc(100svh-180px)] flex flex-col bg-background lg:grid lg:grid-cols-2"
      data-testid={testId}
    >
      {/* Form pane first in the DOM, photo pane second, so the grid places
          them by source order: the form in the first column (the inline-start,
          right in Hebrew) and the photo after it. MEH-4417: the photo used to
          come first and was moved behind the form with `lg:order-*`. While
          the HTML was still arriving the photo was the grid's only child, so
          it was drawn in the form's column and jumped 720 px when the form
          was parsed (CLS 0.400 on /forgot-password, desktop). Never reorder
          the two panes with CSS (__tests__/VisualOrderGuard.test.js). */}
      <div className="flex items-center justify-center px-4 py-12 md:py-16">
        <div
          className="w-full max-w-[416px] mx-auto grid gap-6"
          data-testid="auth-form-pane"
        >
          {(title || subtitle) && (
            <div className="grid gap-2 text-start">
              {title && (
                <PageTitle kind="page">
                  {title}
                </PageTitle>
              )}
              {subtitle && <p className="text-fg-muted text-sm">{subtitle}</p>}
            </div>
          )}
          {children}
        </div>
      </div>
      <AuthHeroPane src={optimizeCloudinary(heroSrc)} testId="auth-hero-pane" />
    </div>
  );
}
