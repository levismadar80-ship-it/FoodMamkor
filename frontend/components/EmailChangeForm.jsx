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

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import Input from "@/components/ui/Input";
import PasswordField from "@/components/ui/PasswordField";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/** @param {unknown} err @param {string} fallback */
function errorText(err, fallback) {
  const detail = /** @type {any} */ (err)?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (detail && typeof detail.message === "string") return detail.message;
  return fallback;
}

export default function EmailChangeForm() {
  const t = useTranslations("settings.profile.email_change");
  const tPw = useTranslations("settings.security.password");
  const tProfile = useTranslations("settings.profile");
  const { updateProfile } = useAuth();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [sentTo, setSentTo] = useState(/** @type {string|null} */ (null));
  const [error, setError] = useState(/** @type {string|null} */ (null));
  // The bounce banner links to #email-change: open the form in place, as
  // Shopify's «Update» beside the email does, instead of a second click.
  useEffect(() => {
    if (window.location.hash === "#email-change") setOpen(true);
  }, []);

  /** @param {import("react").FormEvent} e */
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const saved = await updateProfile({ email: email.trim(), current_password: password });
      setSentTo(saved?.email ?? email.trim());
      setOpen(false);
      setEmail("");
      setPassword("");
    } catch (err) {
      setError(errorText(err, tProfile("save_error_fallback")));
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <div id="email-change" className="mt-2 space-y-2" data-testid="email-change">
        {sentTo && <InlineMessage tone="success">{t("sent", { email: sentTo })}</InlineMessage>}
        <Button variant="outlined" size="sm" onClick={() => setOpen(true)}>
          {t("open")}
        </Button>
      </div>
    );
  }

  return (
    <form id="email-change" onSubmit={submit} className="mt-3 space-y-3" data-testid="email-change">
      <Input
        id="email-change-new"
        type="email"
        dir="ltr"
        required
        label={t("new_label")}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <PasswordField
        id="email-change-password"
        label={tPw("current_label")}
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        showLabel={tPw("eye_show_current")}
        hideLabel={tPw("eye_hide_current")}
      />
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      <Button type="submit" size="sm" disabled={saving || !email.trim() || !password}>
        {t("save")}
      </Button>
    </form>
  );
}
