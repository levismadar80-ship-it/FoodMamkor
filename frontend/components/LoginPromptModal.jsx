// @ts-check
"use client";

import { useEffect } from "react";
import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { trackEvent } from "@/lib/analytics";
import { landingPath } from "@/lib/safe-redirect";
import LoginPromptGoogle from "@/components/LoginPromptGoogle";
import { preloadGsiWhenIdle } from "@/lib/use-google-sign-in";
import { env } from "@/lib/env";
import Dialog from "@/components/ui/Dialog";
import Pressable from "@/components/ui/Pressable";
import Heading from "@/components/ui/Heading";
import IconButton from "@/components/ui/IconButton";

/**
 * LoginPromptModal — lightweight modal that nudges guests toward /login
 * when they attempt a write action (favoriting, etc.).
 *
 * Props:
 *   - open: boolean
 *   - onClose: () => void
 *   - title: string (default: modals.login_prompt.title, «רוצה לשמור?»)
 *            MEH-3130: the reviews / updates / rescue-bag hand-offs name
 *            their own action; the save hearts keep the default.
 *   - message: string (default: modals.login_prompt.default_message)
 *   - nextPath: string (the URL to redirect back to after login)
 *   - reason: string (MEH-3661 — which action asked; analytics only)
 *   - onSignedIn: () => void (MEH-3661 — Google sign-in inside the modal
 *            succeeded. Defaults to onClose. A caller whose onClose drops a
 *            pending action passes its own, or the action it kept for after
 *            sign-in is lost a render before it can run.)
 *
 * Accessibility: ui/Dialog owns it (focus in and back, Tab stays inside, Esc,
 * scrim, the phone's Back, no scroll behind). Focus starts on the login button.
 *
 * Rendering: `interrupt` — drawn on <body>, above an ordinary dialog. Mounted
 * in place it sat inside the gallery's overlay box, and the page's sticky
 * header painted over it whatever its z number (MEH-2215).
 *
 * The one non-obvious consequence, recorded because it is invisible in a diff:
 * a portal moves the DOM node, NOT the React tree, so clicks inside this modal
 * still bubble to whatever React ancestor mounted the FavoriteButton. That is
 * inert today — the ancestors between here and `#section-images` carry no
 * `onClick` (ImageGallery.jsx:240 and :375 are handler-free; the banner's
 * `openLightbox` at :323 is a SIBLING of the overlay wrapper, not an ancestor).
 * It stops being inert the moment someone adds a click handler to the gallery
 * wrapper: a tap on "אולי אחר כך" would then also open the lightbox.
 *
 * @param {object} p
 * @param {boolean} p.open
 * @param {() => void} p.onClose
 * @param {string} [p.title]
 * @param {string} [p.message]
 * @param {string} [p.nextPath]
 * @param {string} [p.reason]
 * @param {() => void} [p.onSignedIn]
 */
export default function LoginPromptModal({
  open,
  onClose: onCloseProp,
  title,
  message,
  nextPath = "/",
  reason = "save",
  onSignedIn,
}) {
  const t = useTranslations("modals.login_prompt");
  const promptMessage = message ?? t("default_message");

  // MEH-3661: every way out without signing in (X, «אולי אחר כך», Esc, the
  // scrim, the phone's Back) is one "dismiss" — measured here, once.
  const onClose = () => {
    trackEvent("login_prompt_action", { reason, action: "dismiss" });
    onCloseProp();
  };
  const handleSignedIn = () => {
    trackEvent("login_prompt_action", { reason, action: "google" });
    (onSignedIn ?? onCloseProp)();
  };
  useEffect(() => {
    if (open) trackEvent("login_prompt_shown", { reason });
  }, [open, reason]);

  // MEH-3744: a closed modal sits beside every guest's save / reserve button.
  // Load Google's script while the page is idle, so the button in the modal
  // draws at once when it opens instead of after a ~1 s download.
  useEffect(() => preloadGsiWhenIdle(env.NEXT_PUBLIC_GOOGLE_CLIENT_ID), []);

  // The link below is a plain <a>, so it carries the language itself.
  const loginHref = `${landingPath("/login")}?redirect=${encodeURIComponent(nextPath)}`;

  return (
    <Dialog open={open} onClose={onClose} labelledBy="login-prompt-title" size="sm" interrupt>
      <div className="relative text-center">
        <IconButton
          type="button"
          onClick={onClose}
          label={t("close_aria")}
          className="absolute -top-3 -end-3 w-11 h-11 flex items-center justify-center text-fg-muted hover:text-text transition rounded-lg focus-visible:ring-2 focus-visible:ring-primary"
        >
          <X size={20} weight="bold" aria-hidden="true" />
        </IconButton>

        {/* MEH-2038: the button spans 12→56px in from the card edge (end-3 +
            w-11) and the p-6 content box starts at 24px, so 32px needs
            clearing — px-8. Reserved SYMMETRICALLY (px-8, not pe-8) because
            this panel is text-center: a one-sided pad would visibly shift the
            heading off its centre while the body copy below stayed centred.
            The reserve is tied to the button's WIDTH, so it grew with it — at
            the earlier 28px button px-6 was enough. Growing a close button
            without re-deriving this number re-opens the collision. */}
        <Heading level={2} size={3}
          id="login-prompt-title"
          className="mb-3 px-8"
        >
          {title ?? t("title")}
        </Heading>
        <p className="text-text mb-6 leading-relaxed">{promptMessage}</p>

        {/* MEH-3661: Google first, as on /login and /register — one tap and
            she never leaves the page. Hidden when Google is not configured. */}
        <LoginPromptGoogle onSuccess={handleSignedIn} />

        {/* eslint-disable-next-line design-system/no-html-anchor -- initial-focus target with a bare /login?redirect= href; ui/Link would add its own ink and the locale prefix, a change of its own */}
        <a
          data-autofocus
          href={loginHref}
          onClick={() => trackEvent("login_prompt_action", { reason, action: "login" })}
          className="block w-full bg-primary text-white py-3 rounded-full hover:bg-primary-dark transition font-medium focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          {t("login_cta")}
        </a>
        <Pressable
          type="button"
          onClick={onClose}
          className="block w-full min-h-touch md:min-h-0 mt-2 text-sm text-fg-muted hover:text-text transition py-2 rounded-lg focus-visible:ring-2 focus-visible:ring-primary"
        >
          {t("dismiss_cta")}
        </Pressable>
      </div>
    </Dialog>
  );
}
