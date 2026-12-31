// @ts-check
"use client";

/**
 * Module:   EmailChangeForm (settings › profile)
 * Purpose:  Lets an account move to a new email address itself: new address +
 *           current password, then a verification email to the new address.
 *           Sapir's choice 09/12/2026 (Refs MEH-4259), after the bounce banner's
 *           «update your address» led to a locked field.
 * Touches:  PATCH /users/me {email, current_password} (users_me._change_email:
 *           password check, verify mail to the new address, notice to the old
 *           one, this device re-armed).
 * Does NOT: show for a Google / Apple account (its address belongs to the
 *           provider; the server refuses it too). Verify the address — the
 *           emailed link does that.
 * Related:  app/[locale]/settings/page.jsx (the password card, same shape);
 *           components/producer/EmailBouncedBanner.jsx (links here).
 */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import Input from "@/components/ui/Input";
import PasswordField from "@/components/ui/PasswordField";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { invalidateApi } from "@/lib/use-api";
import { formErrorMessage } from "@/lib/errors";
import { useMissingFields } from "@/lib/use-missing-fields";
import { validateEmail } from "@/lib/validators";
import RequiredNote from "@/components/ui/RequiredNote";

// The fields sit inside the profile form, and a form inside a form does not
// work: the browser stops the inner submit before React hears it, reloads the
// page and sends nothing. So the <form> itself lives outside, in <body>, and
// the fields and the button name it with the HTML `form` attribute.
const FORM_ID = "email-change-form";

/** @param {{ children?: import("react").ReactNode, onOpenChange?: (open: boolean) => void }} props
 *  `children`: the address as it is now. «שינוי» stands on its line, and goes
 *  under a long one. `onOpenChange`: the page steps its own save button back
 *  while this form is open, so one filled button shows. */
export default function EmailChangeForm({ children, onOpenChange }) {
  const t = useTranslations("settings.profile.email_change");
  const tShort = useTranslations("choice_disclosure");
  const tPw = useTranslations("settings.security.password");
  const tProfile = useTranslations("settings.profile");
  const tMissing = useTranslations("forms.missing");
  const tCommon = useTranslations("settings.security.common");
  const tError = useTranslations("error");
  const { updateProfile } = useAuth();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [sentTo, setSentTo] = useState(/** @type {string|null} */ (null));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  const emailRef = useRef(/** @type {HTMLInputElement|null} */ (null));
  const closedRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const openRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  const pendingFocus = useRef(/** @type {"email"|"email-link"|"button"|null} */ (null));
  // The bounce banner links to #email-change: open the form in place, as
  // Shopify's «Update» beside the email does, instead of a second click.
  // The page renders this after a skeleton, so the browser's own anchor
  // scroll found nothing: scroll here, and follow a later hash change too.
  useEffect(() => {
    const fromHash = () => {
      if (globalThis.location.hash !== "#email-change") return;
      setError(null);
      setOpen(true);
      pendingFocus.current = "email-link";
    };
    fromHash();
    globalThis.addEventListener("hashchange", fromHash);
    return () => globalThis.removeEventListener("hashchange", fromHash);
  }, []);
  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);
  // Focus follows the form: the new-address field when it opens, the open
  // button when it closes after a save (the submit button is gone by then).
  useEffect(() => {
    // Consume the request only in the state it was made for: on mount the
    // hash asks for "email" while the form is still closed.
    const target = pendingFocus.current;
    if ((target === "email" || target === "email-link") && open && emailRef.current) {
      pendingFocus.current = null;
      // Only a link from another page needs a scroll. After a tap on «שינוי»
      // the form opens where the eyes are, and the page stays put.
      if (target === "email-link") openRef.current?.scrollIntoView?.({ block: "nearest" });
      emailRef.current.focus();
    } else if (target === "button" && !open) {
      pendingFocus.current = null;
      closedRef.current?.querySelector("button")?.focus();
    }
  }, [open]);

  const missing = useMissingFields([
    { id: "email-change-new", problem: !validateEmail(email) && tMissing(email.trim() ? "email_invalid" : "email") },
    { id: "email-change-password", problem: !password && tMissing("password") },
  ], { open });

  const cancel = () => {
    setOpen(false);
    setEmail("");
    setPassword("");
    setError(null);
    pendingFocus.current = "button";
  };

  /** @param {import("react").FormEvent} e */
  const submit = async (e) => {
    e.preventDefault();
    // React bubbles through the portal, up to the profile form's own submit.
    e.stopPropagation();
    if (missing.stop()) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await updateProfile({ email: email.trim(), current_password: password });
      setSentTo(saved?.email ?? email.trim());
      setOpen(false);
      setEmail("");
      setPassword("");
      pendingFocus.current = "button";
      // The bounce banner reads this; the new address has no failures.
      invalidateApi("/users/me/email-status");
    } catch (error_) {
      setError(
        formErrorMessage(error_, tError, tProfile("save_error_fallback")),
      );
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <div ref={closedRef} id="email-change" data-testid="email-change">
        {/* Always mounted, so a screen reader announces the text when it lands. */}
        <div aria-live="polite">
          {sentTo && <InlineMessage tone="success" className="mt-2">{t("sent", { email: sentTo })}</InlineMessage>}
        </div>
        <div className="flex flex-wrap items-center gap-x-3">
          {children}
          <Button
            variant="text"
            size="sm"
            className="-ms-3 underline underline-offset-4"
            aria-expanded={false}
            aria-label={t("open")}
            onClick={() => {
              setError(null);
              setOpen(true);
              pendingFocus.current = "email";
            }}
          >
            {tShort("change")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div ref={openRef} id="email-change" className="scroll-mt-24 space-y-3" data-testid="email-change">
      {children}
      {createPortal(<form id={FORM_ID} noValidate onSubmit={submit} />, document.body)}
      <RequiredNote />
      <Input
        ref={emailRef}
        id="email-change-new"
        form={FORM_ID}
        type="email"
        autoComplete="email"
        inputMode="email"
        dir="ltr"
        required
        label={t("new_label")}
        error={missing.of("email-change-new")}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <PasswordField
        id="email-change-password"
        form={FORM_ID}
        autoComplete="current-password"
        label={tPw("current_label")}
        error={missing.of("email-change-password")}
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        showLabel={tPw("eye_show_current")}
        hideLabel={tPw("eye_hide_current")}
      />
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <ActionRow>
        <Button type="submit" form={FORM_ID} size="sm" busy={saving}>
          {t("save")}
        </Button>
        <Button variant="outlined" size="sm" disabled={saving} onClick={cancel}>
          {tCommon("cancel")}
        </Button>
      </ActionRow>
    </div>
  );
}
