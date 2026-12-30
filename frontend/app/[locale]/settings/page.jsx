// @ts-check
"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { Link } from "@/i18n/navigation";
import {
  UserCircle,
  Lock,
  Camera,
  CheckCircle,
} from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import api from "@/lib/api";
import useImageUpload from "@/lib/image-upload";
import { PERSON_PHOTO_ACCEPT } from "@/lib/upload-limits";
import { blockedRequestMessage, formErrorMessage, isBlockedAccountError } from "@/lib/errors";
import { useUserCity } from "@/lib/use-user-city";
import PillTabs from "@/components/ui/PillTabs";
import Card from "@/components/ui/Card";
import CitySearch from "@/components/CitySearch";
import Input from "@/components/ui/Input";
import PasswordField from "@/components/ui/PasswordField";
import PasswordInput from "@/components/PasswordInput";
import { firstFailureMessage } from "@/lib/password-messages";
import { validateIsraeliPhone } from "@/lib/validators";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import { loginHrefBackHere } from "@/lib/safe-redirect";
import InlineMessage from "@/components/ui/InlineMessage";
import Avatar from "@/components/ui/Avatar";
import AvatarRemove from "@/components/AvatarRemove"; // MEH-4856
import { useFocusWhenLost } from "@/lib/use-focus-when-lost";
import { SkeletonBlock } from "@/components/Skeleton";
import AccountDeleteCard from "@/components/AccountDeleteCard"; // MEH-3248
import { PROVIDER_LABEL } from "@/components/IdentityReauth";
import OwnerPasskeyCard, { useOwnerPasskeys } from "@/components/OwnerPasskeyCard"; // MEH-4467
import ConnectedAiAppsCard, { useConnectedApps } from "@/components/ConnectedAiAppsCard"; // MEH-2109
import CartReminderSetting from "@/components/CartReminderSetting"; // Refs MEH-4069
import ButtonSpinner from "@/components/ButtonSpinner";
import SlowLoadingWatch from "@/components/ui/SlowLoadingWatch";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import EmailBouncedBanner from "@/components/producer/EmailBouncedBanner"; // Refs MEH-4259
import EmailChangeForm from "@/components/EmailChangeForm"; // Refs MEH-4259
import Pressable from "@/components/ui/Pressable";
import { useMissingFields } from "@/lib/use-missing-fields";
import AuthUnreachableState from "@/components/AuthUnreachableState";
import { typedDir } from "@/lib/typed-dir";
import OptionalMark from "@/components/ui/OptionalMark";
import RequiredNote from "@/components/ui/RequiredNote";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

const WRONG_PASSWORD = 403;

function SettingsLoadingFallback() {
  const tCommon = useTranslations("settings.common");
  return <SettingsSkeleton label={tCommon("loading")} />;
}

/**
 * MEH-1638: what renders while useAuth() is still resolving /auth/me.
 * Same class of fix as producer/dashboard/DashboardLayoutClient.jsx (PR #2300) but this page
 * sits OUTSIDE the dashboard layout, so it needs its own placeholder.
 * Shape-only, no text — mirrors the final geometry (heading mb-6 → pill tab
 * bar mb-6 → content card) so the real page swaps in without a shift.
 */
function SettingsSkeleton({ label }) {
  return (
    <div
      data-testid="settings-skeleton"
      role="status"
      aria-busy="true"
      className="max-w-3xl mx-auto px-4 py-8"
    >
      <span className="sr-only">{label}</span>
      {/* h1: text-3xl line ≈ h-9, mb-6 — same slot as the real heading */}
      <SkeletonBlock as="div" watch className="h-9 w-48 rounded-md mb-6" />
      {/* tab bar: p-1 pill + py-2 buttons ≈ 46px, mb-6 */}
      <SkeletonBlock as="div" className="h-[46px] w-full max-w-xs rounded-full mb-6" />
      <div className="space-y-4">
        <SkeletonBlock as="div" className="h-28 rounded-lg" />
        <SkeletonBlock as="div" className="h-28 rounded-lg" />
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const { loading } = useAuth();
  // Outside the Suspense, so one skeleton holds from the server's HTML until
  // auth answers: the fallback followed by a second skeleton was a blink.
  if (loading) return <SettingsLoadingFallback />;
  return (
    <Suspense fallback={<SettingsLoadingFallback />}>
      <SettingsPageBody />
    </Suspense>
  );
}

function SettingsPageBody() {
  const tCommon = useTranslations("settings.common");
  const { user, authUnreachable } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  // Asked for here, so the security tab opens with the card already in place.
  useOwnerPasskeys();

  const urlTab = params.get("tab");
  // MEH-1355: the "business" tab was removed — its status/support surface is
  // now the canonical /producer/dashboard (per MEH-963). ?tab=business falls
  // back to profile.
  const validTabs = ["profile", "security"];
  const initialTab = validTabs.includes(urlTab) ? urlTab : "profile";
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    // MEH-2982: come back to /settings after signing in, not to "/".
    // MEH-4467: a session the server could not confirm is not signed out.
    if (!user && !authUnreachable) router.push(loginHrefBackHere());
  }, [user, authUnreachable, router]);

  const selectTab = useCallback(
    (next) => {
      setTab(next);
      const qp = new URLSearchParams(params.toString());
      qp.set("tab", next);
      // MEH-1294: shallow History API, not router.replace — a tab switch should not
      // trigger an RSC navigation. window.location.pathname keeps the locale prefix
      // on /en/settings (the old hardcoded "/settings" dropped it). Same-URL guard.
      // REUSES: frontend/app/[locale]/events/EventsClient.jsx:159-170.
      const qs = qp.toString();
      if (typeof window === "undefined") return;
      if (qs === window.location.search.replace(/^\?/, "")) return;
      window.history.replaceState(null, "", `${window.location.pathname}?${qs}`);
    },
    [params],
  );

  // MEH-1638: auth loading and unauthenticated were one null-returning branch.
  //   - auth loading → SettingsPage shows the page's shape.
  //   - !user → the effect above is already redirecting to /login; returning
  //     null is deliberate and UNCHANGED (rendering here would flash behind
  //     the redirect). Same split as producer/dashboard/DashboardLayoutClient.jsx:125-132.
  if (!user) return authUnreachable ? <AuthUnreachableState /> : null;

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <PageTitle kind="tool" className="mb-6">
        {tCommon("page_heading")}
      </PageTitle>

      {/* Tab bar — MEH-4375: the shared pill row (ui/PillTabs), which keeps
          MEH-2199's keyboard layer (hooks/useTabsKeyboard.js). */}
      <PillTabs
        label={tCommon("tabs_aria")}
        value={tab}
        onChange={selectTab}
        className="mb-6"
        tabs={[
          {
            value: "profile",
            label: tCommon("tab_profile"),
            icon: (active) => <UserCircle size={16} weight={active ? "fill" : "regular"} />,
          },
          {
            value: "security",
            label: tCommon("tab_security"),
            icon: (active) => <Lock size={16} weight={active ? "fill" : "regular"} />,
          },
        ]}
      />

      {tab === "profile" && (
        <div className="space-y-4">
          <ProfileTab />
          <CartReminderSetting />
        </div>
      )}
      {tab === "security" && <SecurityTab />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// פרופיל
// ---------------------------------------------------------------------------

// Exported for isolation tests (SettingsPhoneDisabledReason.test.jsx), which
// assert the phone-validation UX directly.
// MEH-1700: this comment used to add "the full-page mount is skipped in vitest
// (stale mock drift, see SettingsPage.test.jsx)". That stopped being true on
// 2026-08-04 — SettingsPage.test.jsx is un-skipped and green — and a comment
// asserting a skip that no longer exists is how the next reader concludes this
// page has no full-mount coverage. The export stays: isolation tests are still
// the right shape for per-field UX.
export function ProfileTab() {
  const { user, updateProfile, refreshUser } = useAuth();
  // MEH-1485: mirror a saved profile city into localStorage user_city so the
  // consumer filters (home/map/FridayDeliveryStrip) update in the same
  // session — reuses the mehamakor:city-changed event via setCity.
  const { setCity: setUserCity } = useUserCity();
  const tCommon = useTranslations("settings.common");
  const t = useTranslations("settings.profile");
  const tError = useTranslations("error");
  const tMissing = useTranslations("auth.register.consumer.validation");
  const [name, setName] = useState(user.name || "");
  const [city, setCity] = useState(user.city || "");
  const [phone, setPhone] = useState(user.phone || "");
  // MEH-1190: track blur so the invalid-phone message shows only after the
  // user leaves the field (mirrors the /register onBlur pattern), not on
  // every keystroke — but canSave is gated on validity regardless of touch.
  // MEH-1261 F4: seed `touched` when the SAVED phone is already invalid (a
  // value stored before MEH-1190's validation existed) — otherwise Save is
  // disabled on mount with no visible reason until the field is blurred.
  // The paste path is covered by onPaste below for the same reason.
  const [phoneTouched, setPhoneTouched] = useState(
    () => !!(user.phone || "").trim() && !validateIsraeliPhone(user.phone),
  );
  const [emailOpen, setEmailOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  // MEH-4467: what happened to the photo is said under the photo. At the end
  // of the form it was drawn below the screen, so the tap looked ignored.
  const [photoNote, setPhotoNote] = useState(/** @type {{ text: string, failed: boolean } | null} */ (null));

  const trimmedName = name.trim();
  // MEH-1190: empty phone is allowed (optional field); a non-empty value must
  // pass validateIsraeliPhone (reused from lib/validators — no new regex).
  const phoneValid = !phone.trim() || validateIsraeliPhone(phone);
  const dirty =
    trimmedName !== (user.name || "") ||
    city.trim() !== (user.city || "") ||
    phone.trim() !== (user.phone || "");
  const canSave = dirty && !!trimmedName && phoneValid;

  const isOAuth = !!user.is_oauth;
  const oAuthProvider = PROVIDER_LABEL[user.oauth_provider];

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const patch = {};
      if (trimmedName !== user.name) patch.name = trimmedName;
      if (city.trim() !== (user.city || "")) patch.city = city.trim();
      if (phone.trim() !== (user.phone || "")) patch.phone = phone.trim();
      await updateProfile(patch);
      // MEH-1485: when the city changed, push it to localStorage so the
      // filters reflect it this session (setCity dispatches the shared
      // city-changed event; the auth-context write-back skips it as a no-op).
      if (Object.prototype.hasOwnProperty.call(patch, "city")) {
        setUserCity(patch.city || null);
      }
      setMessage(t("saved_msg"));
      setTimeout(() => setMessage(null), 3000);
    } catch (err) {
      setError(formErrorMessage(err, tError, t("save_error_fallback")));
    } finally {
      setSaving(false);
    }
  };

  const { uploading, pick } = useImageUpload({
    to: "avatar",
    words: { t: tError, failed: t("avatar_upload_error_fallback"), type: tError("api.person_photo_format"), size: t("upload_size_error") },
    onError: (text) => setPhotoNote(text ? { text, failed: true } : null),
  });
  // MEH-4856: an upload and a removal never run together, and after a removal
  // the focus goes to the photo picker (its button is gone).
  const [removing, setRemoving] = useState(false);
  const photoRow = useRef(null);
  const focusPhoto = useFocusWhenLost(photoRow);
  const handleAvatarChange = (e) =>
    pick(e, async () => {
      await refreshUser();
      const done = { text: t("avatar_uploaded_msg"), failed: false };
      setPhotoNote(done);
      setTimeout(() => setPhotoNote((now) => (now === done ? null : now)), 3000);
    });

  const emailNow = <p data-testid="profile-email" className="min-w-0 break-words text-text"><bdi dir="ltr">{user.email}</bdi></p>;
  return (
    // MEH-2565: card from md up only. On a phone the profile form uses the full
    // width; the security tab keeps its cards (three separate sections).
    <section role="tabpanel" aria-label={t("tabpanel_aria")} className="md:bg-surface md:border md:border-border md:rounded-lg md:p-6">
      {/* Avatar */}
      <div ref={photoRow} className="flex items-start gap-4 mb-6">
        <label
          htmlFor="avatar-upload"
          title={t("avatar_title")}
          className="relative w-16 h-16 rounded-full cursor-pointer group shrink-0"
          aria-label={t("avatar_aria")}
        >
          {/* MEH-3069: the shared circle; email initial when there is no name. */}
          <Avatar src={user.avatar_url} name={user.name || user.email} size={64} />
          {/* MEH-222: says the picture can be changed. A badge on the corner: a
              camera over the whole circle covered the initial (MEH-4467). */}
          <span
            data-testid="avatar-camera"
            className="absolute -bottom-0.5 -end-0.5 grid h-6 w-6 place-items-center rounded-full bg-primary text-white ring-2 ring-background group-hover:bg-primary-dark"
          >
            <Camera size={14} weight="bold" aria-hidden="true" />
          </span>
          {uploading && (
            <div className="absolute inset-0 rounded-full bg-black/50 flex items-center justify-center">
              <ButtonSpinner size={24} className="text-white" />
              <SlowLoadingWatch kind="action" />
            </div>
          )}
        </label>
        <input id="avatar-upload" data-testid="avatar-upload" type="file" accept={PERSON_PHOTO_ACCEPT} className="sr-only" onChange={handleAvatarChange} disabled={uploading || removing} data-focus="photo" />
        <div className="min-w-0">
          <p className="font-semibold text-text">{user.name}</p>
          <p className="text-sm text-fg-muted break-words"><bdi dir="ltr">{user.email}</bdi></p>
          <p className="text-xs text-fg-muted mt-0.5">{t(user.avatar_url ? "avatar_hint" : "avatar_hint_none")}</p>
          {user.avatar_url && <AvatarRemove onNote={setPhotoNote} onBusy={setRemoving} onRemoved={() => focusPhoto("photo")} disabled={uploading} />}
          {photoNote && (
            <InlineMessage size="xs" tone={photoNote.failed ? "error" : "success"} className="mt-1">{photoNote.text}</InlineMessage>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} data-chat-hide="" className="space-y-4">
        <RequiredNote />
        {/* MEH-1145 Wave E3: plain labeled field → ui/Input (canon; text-align
            via className, dir via ...rest — both pass through unchanged). */}
        <Input
          id="profile-name"
          {...serverTextLimit(SHARED.person_name_max)}
          type="text"
          autoComplete="name"
          label={t("field_name_label")}
          error={trimmedName ? undefined : tMissing("name_required")}
          value={name}
          dir={typedDir(name)}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <div>
          <label htmlFor="profile-city" className="block text-sm font-medium mb-1">
            {t("field_city_label")} <OptionalMark />
          </label>
          <CitySearch
            id="profile-city"
            value={city}
            onChange={setCity}
            placeholder={t("field_city_placeholder")}
          />
          <p className="text-xs text-fg-muted mt-1 text-start">
            {t("field_city_hint")}
          </p>
        </div>
        {/* Refs MEH-4259: our emails to this address bounce (every account). */}
        <EmailBouncedBanner onSettings />
        <div>
          {/* Text, not a locked field: a box with a button under it read as two
              fields (Sapir 30/12/2026). The number in PhoneVerifyCard is shown the same way. */}
          <p className="text-sm font-medium text-text">{t("field_email_label")}</p>
          {/* Refs MEH-4259: self-serve change, Sapir 09/12 (decision card), so
              «לשינוי מייל, פנו לתמיכה» is gone; a Google / Apple account keeps its hint. */}
          {isOAuth ? (
            <>
              {emailNow}
              <p className="text-xs text-fg-muted mt-1 text-start">
                {t("email_oauth_hint", { provider: oAuthProvider ?? t("email_oauth_provider_fallback") })}
              </p>
            </>
          ) : (
            <EmailChangeForm onOpenChange={setEmailOpen}>{emailNow}</EmailChangeForm>
          )}
        </div>
        {/* MEH-1145 Wave E3: plain tel field → ui/Input; the optional-suffix
            label passes as a node and the hint folds into helperText (wired to
            aria-describedby, start-aligned = right in RTL — same as before). */}
        <Input
          id="profile-phone"
          type="tel"
          autoComplete="tel"
          label={
            <>
              {t("field_phone_label")}{" "}
              <OptionalMark />
            </>
          }
          helperText={t("field_phone_hint")}
          error={phoneTouched && !phoneValid ? t("field_phone_error") : undefined}
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          onBlur={() => setPhoneTouched(true)}
          // MEH-1261 F4: a pasted value is a completed entry, not typing in
          // progress — surface the invalid-phone reason immediately instead of
          // leaving the Save button dead with no message until blur.
          onPaste={() => setPhoneTouched(true)}
          // MEH-1617: value moved to settings.profile.field_phone_placeholder,
          // alongside its field_phone_label / _hint / _error siblings.
          placeholder={t("field_phone_placeholder")}
          dir="ltr"
        />

        {message && (
          <p className="text-sm text-primary flex items-center gap-1" role="status">
            <CheckCircle size={16} weight="fill" aria-hidden="true" />
            {message}
          </p>
        )}
        {error && <InlineMessage>{error}</InlineMessage>}

        {/* One filled button at a time: while the address form is open its save
            is the main one. This one waits until there is something to save. */}
        {(!emailOpen || dirty) && (
          <Button
            type="submit"
            disabled={!canSave || saving}
            variant={emailOpen ? "outlined" : "primary"} size="lg" className="w-full sm:w-auto"
          >
            {saving ? tCommon("saving") : tCommon("save_cta")}
          </Button>
        )}
      </form>
    </section>
  );
}

// ---------------------------------------------------------------------------
// אבטחה
// ---------------------------------------------------------------------------

function SecurityTab() {
  const { user } = useAuth();
  const isOAuth = !!user.is_oauth;
  // MEH-4467: a list of any length. What stands under it is drawn once its
  // height is known, so a tap never lands on a card that has just moved.
  const { data: apps, error: appsError } = useConnectedApps();

  return (
    <div className="space-y-4">
      <PasswordChangeCard isOAuth={isOAuth} provider={PROVIDER_LABEL[user.oauth_provider]} />
      <OwnerPasskeyCard />
      <ConnectedAiAppsCard />
      {(apps !== undefined || appsError) && (
        <>
          <LogoutAllDevicesCard />
          <AccountDeleteCard />
        </>
      )}
    </div>
  );
}

/**
 * A closed row until its button is tapped (approved mockup, 23/12; the same
 * shape as EmailChangeForm): three open fields read as something to fill in.
 */
function PasswordChangeCard({ isOAuth, provider }) {
  // MEH-628: scoped translator for password-policy failure copy.
  const tValidation = useTranslations("auth.passwordValidation");
  // MEH-629 item 2: re-uses the existing reset-flow key for the
  // "new password" label + aria-label (same canonical HE string).
  const tReset = useTranslations("auth.passwordRecovery.reset");
  // MEH-475 S2-a: card-scoped translator (security.common reserved for S2-b/c).
  const t = useTranslations("settings.security.password");
  const tError = useTranslations("error");
  const tCommon = useTranslations("settings.security.common");
  const tMissing = useTranslations("forms.missing");
  const tProfile = useTranslations("settings.profile");
  const [open, setOpen] = useState(false);
  const cardRef = useRef(/** @type {HTMLElement | null} */ (null));
  const moveFocus = useRef(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [nextOk, setNextOk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const [currentError, setCurrentError] = useState(/** @type {string | null} */ (null));

  // Focus follows the row: the first field when the form opens, the button
  // when it closes (the control that had focus is gone by then).
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    /** @type {HTMLElement | null | undefined} */ (
      cardRef.current?.querySelector(open ? "#sec-current" : "button")
    )?.focus();
  }, [open]);

  const toggle = (nextOpen) => {
    moveFocus.current = true;
    setCurrent(""); setNext(""); setConfirm(""); setNextOk(false);
    setError(null);
    setCurrentError(null);
    setMessage(null);
    setOpen(nextOpen);
  };

  const mismatch = confirm.length > 0 && confirm !== next;
  // MEH-4467: the button stays pressable and the press says what is missing.
  const missing = useMissingFields([
    { id: "sec-current", problem: !current && tMissing("password") },
    { id: "pw-new", problem: !nextOk && t(next ? "new_missing" : "new_empty") },
    { id: "sec-confirm", problem: (!confirm && t("confirm_empty")) || (next !== confirm && t("mismatch_error")) },
  ], { open });
  // MEH-306: nextOk comes from <PasswordInput onValidityChange> (length OK
  // + breach not detected). Reuse (same_as_current) is enforced server-side
  // — no client check possible without exposing current_hash.

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isOAuth || missing.stop()) return;
    setSaving(true);
    setError(null);
    setCurrentError(null);
    setMessage(null);
    try {
      await api.patch("/users/me/password", { current_password: current, new_password: next });
      // 204 — backend reissued refresh + fingerprint cookies via Set-Cookie
      // (sub-A commit 52bb5f5). Browser auto-stores; /auth/refresh on this
      // device keeps working with the new cookies.
      toggle(false);
      setMessage(t("save_toast"));
    } catch (err) {
      const status = err?.response?.status;
      const detail = err?.response?.data?.detail;
      if (
        status === 422 &&
        detail &&
        typeof detail === "object" &&
        Array.isArray(detail.failures)
      ) {
        // MEH-306: backend ships {failures: ["too_short"|"too_common"|"same_as_current"]}.
        // Reuse (same_as_current) only fires from this endpoint (server has
        // current_hash); PasswordInput shows a "נבדק בשרת" pending tile
        // pre-submit so the user knows the check happens here.
        setError(firstFailureMessage(detail.failures, tValidation));
      } else if (status === WRONG_PASSWORD && typeof detail === "string" && !isBlockedAccountError(err)) {
        // The one 403 with a plain sentence here is the wrong current password:
        // it belongs on that field, not under the whole form.
        flushSync(() => setCurrentError(detail));
        document.getElementById("sec-current")?.focus();
      } else {
        setError(formErrorMessage(err, tError, t("error_fallback")));
      }
    } finally {
      setSaving(false);
    }
  };

  if (isOAuth) {
    return (
      <Card as="section" padding="xl" role="tabpanel" aria-label={t("oauth_tabpanel_aria")}>
        <SectionHeading size="tool" className="mb-1">{t("oauth_heading")}</SectionHeading>
        <p className="text-sm text-fg-muted">
          {t("oauth_body", { provider: provider ?? tProfile("email_oauth_provider_fallback") })}
        </p>
      </Card>
    );
  }

  return (
    <Card as="section" padding="xl" ref={cardRef} data-testid="password-card">
      <div className="flex items-center justify-between gap-4 min-h-touch">
        <SectionHeading size="tool">{t("oauth_heading")}</SectionHeading>
        {open ? (
          <Link href="/forgot-password" className="tap-area text-sm text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">
            {t("forgot_link")}
          </Link>
        ) : (
          <Button variant="outlined" size="sm" aria-expanded={false} onClick={() => toggle(true)}>
            {t("heading")}
          </Button>
        )}
      </div>
      {/* Always mounted, so a screen reader announces the text when it lands. */}
      <div aria-live="polite">
        {message && <InlineMessage tone="success" className="mt-3">{message}</InlineMessage>}
      </div>

      {open && <form noValidate onSubmit={handleSubmit} className="mt-4 space-y-4">
        <RequiredNote />
        {/* Current password */}
        <PasswordField
          id="sec-current"
          label={t("current_label")}
          required
          autoComplete="current-password"
          error={missing.of("sec-current") || currentError}
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value);
            setCurrentError(null);
          }}
          showLabel={t("eye_show_current")}
          hideLabel={t("eye_hide_current")}
        />

        {/* New password — MEH-306: PasswordInput owns input + eye toggle
            + live policy preview. showCurrentPasswordReuse renders a
            "נבדק בשרת" pending tile because reuse-vs-current_hash is
            enforced inside the change_password handler (server-only). */}
        <div>
          <label htmlFor="pw-new" className="block text-sm font-medium mb-1">
            {tReset("password_aria")}{" "}
            <span className="text-error" aria-hidden="true">
              *
            </span>
          </label>
          <PasswordInput
            id="pw-new"
            name="new"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            placeholder=""
            ariaLabel={tReset("password_aria")}
            showCurrentPasswordReuse={true}
            onValidityChange={setNextOk}
            invalid={Boolean(missing.of("pw-new"))}
            error={missing.of("pw-new")}
          />
        </div>

        {/* Confirm password */}
        <div>
          <PasswordField
            id="sec-confirm"
            label={t("confirm_label")}
            required
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            invalid={mismatch}
            error={mismatch ? undefined : missing.of("sec-confirm")}
            showLabel={t("eye_show_confirm")}
            hideLabel={t("eye_hide_confirm")}
          />
          {mismatch && (
            <InlineMessage size="xs" className="mt-1 text-start">{t("mismatch_error")}</InlineMessage>
          )}
        </div>

        {error && <InlineMessage>{error}</InlineMessage>}

        <ActionRow>
          <Button
            type="submit"
            disabled={saving}
            variant="primary" size="lg"
          >
            {saving ? t("submit_saving") : t("submit_cta")}
          </Button>
          <Button variant="outlined" size="lg" disabled={saving} onClick={() => toggle(false)}>
            {tCommon("cancel")}
          </Button>
        </ActionRow>
      </form>}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Logout all devices
// ---------------------------------------------------------------------------

function LogoutAllDevicesCard() {
  const { logoutAllDevices } = useAuth();
  // MEH-475 S2-b: card-scoped + shared-common translators.
  const t = useTranslations("settings.security.logout_all");
  const tError = useTranslations("error");
  const tCommon = useTranslations("settings.security.common");
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(false);

  const handleLogout = async () => {
    setLoading(true);
    setError(null);
    try {
      await logoutAllDevices();
      setConfirming(false);
      setDone(true);
    } catch (err) {
      setError(blockedRequestMessage(err, tError) || tCommon("error_retry"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card as="section" padding="xl">
      <div className="md:flex md:items-center md:justify-between md:gap-8">
        <div>
          <SectionHeading size="tool" className="mb-1">{t("heading")}</SectionHeading>
          <p className="text-sm text-fg-muted">{t("body")}</p>
        </div>
        {!confirming && (
          <Pressable
            type="button"
            onClick={() => {
              setDone(false);
              setConfirming(true);
            }}
            className="mt-4 md:mt-0 shrink-0 min-h-touch border border-warning-700 text-warning-700 px-5 py-2 rounded-full text-sm font-medium hover:bg-warning-50 transition"
          >
            {t("heading")}
          </Pressable>
        )}
      </div>

      {/* Always mounted, so a screen reader announces the text when it lands. */}
      <div aria-live="polite">
        {done && <InlineMessage tone="success" className="mt-3">{t("done")}</InlineMessage>}
      </div>

      {confirming && (
        <div className="mt-4 rounded-md bg-warning-50 border border-warning-200 p-4 space-y-3">
          <p className="text-sm text-warning-800 font-medium">{t("confirm_prompt")}</p>
          <ActionRow>
            <Button variant="danger" size="sm" onClick={handleLogout} loading={loading} loadingText={t("confirm_submitting")}>
              {t("confirm_submit")}
            </Button>
            <Button variant="outlined" size="sm" onClick={() => setConfirming(false)} disabled={loading}>
              {tCommon("cancel")}
            </Button>
          </ActionRow>
          {error && <InlineMessage size="xs">{error}</InlineMessage>}
        </div>
      )}
    </Card>
  );
}
