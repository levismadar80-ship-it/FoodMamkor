// @ts-check
"use client";

import { useState } from "react";
import { EnvelopeSimple, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import { usePathname } from "@/i18n/navigation";
import { useResendVerification } from "@/lib/use-resend-verification";
import Pressable from "@/components/ui/Pressable";
import InlineMessage from "@/components/ui/InlineMessage";
import IconButton from "@/components/ui/IconButton";
import MarkedText from "@/components/ui/MarkedText";

// MEH-1071: per-session dismiss key. sessionStorage (not localStorage) so the
// nudge returns in a fresh browser session but stays gone for the current one.
const DISMISS_KEY = "verify-banner-dismissed";

/**
 * VerifyBanner — email-verification nudge for logged-in, unverified users.
 *
 * Relocated out of Header.jsx (MEH-731): it used to render inside the sticky
 * <header>, which grew the floating-navbar band and pushed the homepage hero
 * down, breaking the pill's floating-over-hero look. Now rendered as the first
 * block of <main> (app/[locale]/layout.js) so the pill stays pure; still shows
 * on every page and while scrolled. Gate: user && !email_verified && !dismissed.
 *
 * MEH-1071: on-brand restyle (bg-background-alt + border-border, replacing the
 * off-token amber surface; EnvelopeSimple gold accent) + a per-session dismiss
 * (Phosphor X on the end side, 44px target) that writes sessionStorage so the
 * banner stays hidden for the session and returns in a fresh one. SSR-safe: the
 * dismiss state reads sessionStorage only behind a `typeof window` guard.
 *
 * Touches:  POST /auth/resend-verify (Resend email).
 * Does NOT: render any nav chrome — that's Header.jsx.
 * History:  MEH-39 (origin, inside Header); MEH-731 (extracted + relocated);
 *           MEH-1071 (brand restyle + per-session dismiss).
 */
export default function VerifyBanner() {
  const { user } = useAuth();
  const t = useTranslations();
  // MEH-1164 B: resend action + status extracted to a shared hook so this
  // banner and the per-form UnverifiedEmailNotice drive the same flow.
  const { resendSent, resendSending, resendError, handleResend } =
    useResendVerification();
  // SSR-safe lazy init: sessionStorage is only touched behind a typeof-window
  // guard. The banner never renders on the server (user is null there), so no
  // hydration mismatch — the client is the first place this runs with a user.
  const [dismissed, setDismissed] = useState(
    // eslint-disable-next-line no-restricted-syntax -- the dismiss flag only keeps the banner away; the banner itself waits for auth, a separate shift tracked in MEH-1658
    () => typeof window !== "undefined" && sessionStorage.getItem(DISMISS_KEY) === "1"
  );

  const pathname = usePathname();
  // MEH-3660: a business in draft has «אישור כתובת האימייל» as a row in her
  // dashboard checklist, so the banner would say it twice there.
  const checklistOwnsIt =
    pathname === "/producer/dashboard" &&
    user?.producer_status === "draft" &&
    user?.producer_kind !== "organizer";

  // Same condition the banner carried inside Header (user && !verified), now
  // also gated on the per-session dismiss.
  if (!user || user.email_verified !== false || dismissed || checklistOwnsIt) return null;

  const handleDismiss = () => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem(DISMISS_KEY, "1");
    }
    setDismissed(true);
  };

  return (
    // MEH-1071: on-brand surface (background-alt + border-border) replaces the
    // amber-50/amber-200 treatment. Relative so the end-side dismiss button can
    // pin; pe-11 reserves room for it so the centered content never overlaps.
    <div data-verify-banner="" className="relative bg-background-alt border-b border-border px-4 py-2.5">
      <div className="flex items-center justify-center gap-3 text-sm flex-wrap pe-11">
        <span className="text-text inline-flex items-center gap-1"><EnvelopeSimple size={16} className="text-accent" />{t("auth.verify.banner")}</span>
        {resendError ? (
          <InlineMessage as="span" size="xs" className="font-medium">{resendError}</InlineMessage>
        ) : !resendSent ? (
          <Pressable
            onClick={handleResend}
            disabled={resendSending}
            className="tap-area text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current text-xs font-medium disabled:opacity-50"
          >
            {resendSending ? t("auth.verify.sending") : t("auth.verify.resend")}
          </Pressable>
        ) : (
          <span className="text-green-700 text-xs font-medium"><MarkedText mark="done">{t("auth.verify.sent")}</MarkedText></span>
        )}
      </div>
      {/* Dismiss — end side (RTL: visual left), 44px tap target. */}
      <IconButton
        type="button"
        onClick={handleDismiss}
        label={t("auth.verify.dismiss")}
        className="absolute end-1 top-1/2 -translate-y-1/2 flex items-center justify-center w-11 h-11 rounded-full text-fg-muted hover:text-text focus-ring"
      >
        <X size={18} aria-hidden="true" />
      </IconButton>
    </div>
  );
}
