// @ts-check
/**
 * Module:   AuthFormLayout
 * Purpose:  The page of a short account form (/forgot-password,
 *           /reset-password): title, one line, the form, in one centred
 *           column on cream. No photo: these are a step on the way back in,
 *           not a door like /login and /register, and the same crate photo
 *           stood on five pages (MEH-4467, 24/12/2026).
 * Props:    title (h1), subtitle, children (the form), testId, heroSrc (the
 *           photo beside the column from lg up: only the «we sent you a mail»
 *           screen of /register, whose form stood beside the same photo).
 * Does NOT: own any form logic or copy.
 * Related:  components/auth/AuthHeroPane.jsx (the photo of /login, /register) ·
 *           components/StatusPage.jsx (the screen of a dead reset link).
 * History:  MEH-2568 (creation as AuthSplitLayout, with the photo pane).
 */
import AuthHeroPane from "@/components/auth/AuthHeroPane";
import { optimizeCloudinary } from "@/lib/cloudinary";
import PageTitle from "@/components/ui/PageTitle";

/** @param {{ title?: import("react").ReactNode, subtitle?: import("react").ReactNode, children?: import("react").ReactNode, testId?: string, heroSrc?: string }} props */
export default function AuthFormLayout({ title, subtitle, children, testId, heroSrc }) {
  return (
    <div
      className={`min-h-[calc(100svh-180px)] bg-background ${heroSrc ? "flex flex-col lg:grid lg:grid-cols-2" : ""}`}
      data-testid={testId}
    >
      <div className={`flex justify-center px-4 py-12 ${heroSrc ? "items-center md:py-16" : "md:py-20"}`}>
      <div
        className="w-full max-w-[416px] grid content-start gap-6"
        data-testid="auth-form-pane"
      >
        {(title || subtitle) && (
          <div className="grid gap-2 text-start">
            {title && <PageTitle kind="page">{title}</PageTitle>}
            {subtitle && <p className="text-fg-muted text-sm">{subtitle}</p>}
          </div>
        )}
        {children}
      </div>
      </div>
      {heroSrc && <AuthHeroPane src={optimizeCloudinary(heroSrc)} testId="auth-hero-pane" />}
    </div>
  );
}
