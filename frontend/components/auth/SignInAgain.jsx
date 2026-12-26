// @ts-check
"use client";
/**
 * Module:   SignInAgain
 * Purpose:  The session ended while someone was filling a form. The page stays
 *           as it is, with every word in it, and this covers it until the same
 *           account signs in (WCAG 2.2.5 «Re-authenticating»). One place for
 *           every form on the site; a form does nothing for it.
 * Touches:  marks the rest of the page `inert` while it is up.
 * Does NOT: keep what was typed anywhere: nothing is stored, a reload loses it.
 *           Send the refused request again: the person presses «שמירה» herself.
 *           Decide who may see the page: lib/auth-context.js `settle` throws
 *           the page away when another account signs in.
 * Why solid: the computer may be a shared one, signed out from afar. Whoever
 *           sits there now must not read the page through a see-through cover.
 * Related:  lib/page-in-use.js (when), components/auth/SignInAgainForm.jsx.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import SectionHeading from "@/components/ui/SectionHeading";
import { useAuth } from "@/lib/auth-context";
import { acquireScrollLock } from "@/lib/scroll-lock";
import useBackCloses from "@/lib/use-back-closes";

const staysOpen = () => {};

/** «dana@gmail.com» → «d•••@gmail.com»: enough for her, not for the next person. @param {string | undefined} email */
export function maskedEmail(email) {
  const at = email?.lastIndexOf("@") ?? -1;
  return email && at > 0 ? `${email[0]}•••${email.slice(at)}` : "";
}

/** Nothing outside the cover can be clicked, reached by Tab, read aloud or
 * printed, what is added while it is up included (a toast, a late window).
 * A layout effect: its clean-up runs before the focus goes back to the form.
 * @param {{ current: HTMLElement | null }} ref */
function useOnlyThis(ref) {
  useLayoutEffect(() => {
    /** @type {Set<Element>} */
    const behind = new Set();
    const hide = () => {
      for (const el of document.body.children) {
        if (el.contains(ref.current) || el.hasAttribute("inert")) continue;
        el.setAttribute("inert", "");
        el.classList.add("print:hidden");
        behind.add(el);
      }
    };
    hide();
    const watcher = new MutationObserver(hide);
    watcher.observe(document.body, { childList: true });
    return () => {
      watcher.disconnect();
      for (const el of behind) { el.removeAttribute("inert"); el.classList.remove("print:hidden"); }
    };
  }, [ref]);
}

/** The sign-in fields, loaded only when needed. A failed download can be tried again. */
function useSignInForm() {
  const [loaded, setLoaded] = useState(/** @type {typeof import("@/components/auth/SignInAgainForm") | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    import("@/components/auth/SignInAgainForm").then(
      (m) => { if (live) setLoaded(m); },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [attempt]);
  const retry = () => { setFailed(false); setAttempt((n) => n + 1); };
  return { Form: loaded?.default, failed, retry };
}

function Cover() {
  const t = useTranslations("auth.again");
  const tError = useTranslations("error");
  const { user, logout } = useAuth();
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const titleId = useId();
  const { Form, failed, retry } = useSignInForm();
  useOnlyThis(ref);
  useDialogFocus(ref, true);
  // Escape and the phone's Back do nothing here, and do not close a window
  // behind the cover: the words are in it.
  useDialogEscape(true, staysOpen);
  useBackCloses(true, staysOpen);
  useEffect(() => acquireScrollLock(document.body), []);

  return (
    <div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="sign-in-again"
      className="fixed inset-0 z-sign-in-again overflow-y-auto bg-background"
    >
      {/* grid-cols-1: without it the column is as wide as its longest button,
          which with enlarged text is wider than the phone (MEH-4467). */}
      <div className="mx-auto grid min-h-full grid-cols-1 w-full max-w-[416px] content-center gap-6 px-4 py-8 text-start">
        <div className="grid gap-2">
          <SectionHeading id={titleId} size="content" tabIndex={-1} data-autofocus className="focus:outline-none">
            {t("title")}
          </SectionHeading>
          <p className="text-base text-fg-muted [overflow-wrap:anywhere]">
            {t.rich("body", { email: () => <bdi dir="ltr">{maskedEmail(user?.email)}</bdi> })}
          </p>
        </div>
        {Form && <Form />}
        {failed && (
          <div className="grid gap-3">
            <InlineMessage>{tError("mapper.network")}</InlineMessage>
            <Button onClick={retry}>{tError("retry")}</Button>
          </div>
        )}
        <Button variant="text" onClick={logout} data-testid="sign-in-again-leave">
          {t("leave")}
        </Button>
      </div>
    </div>
  );
}

export default function SignInAgain() {
  const { signInAgain } = useAuth();
  return signInAgain ? createPortal(<Cover />, document.body) : null;
}
