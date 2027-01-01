// @ts-check
/* eslint-disable max-lines-per-function, complexity, security/detect-object-injection -- one admin form; the keys index the settings object the server sent, never user input */
"use client";

import { useCallback, useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { errorMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { showToast } from "@/lib/toast";
import { useAdminAction } from "@/lib/use-admin-action";
import { useAskFirst } from "@/components/ui/use-ask-first";
import { withSeen } from "@/lib/use-seen";
import AdminLoadError from "@/components/admin/AdminLoadError";
import InfoTooltip from "@/components/InfoTooltip";
import DateField from "@/components/ui/DateField";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import ChecklistSettings from "./ChecklistSettings";
import PasskeySettings from "./PasskeySettings";
import { SkeletonForm } from "@/components/Skeleton";
import Button from "@/components/ui/Button";
import Switch from "@/components/ui/Switch";
import { HOLIDAYS } from "@/lib/holidays";
import PageTitle from "@/components/ui/PageTitle";
import Select from "@/components/ui/Select";

// MEH-3818: how long the page holds its skeleton for the checklist and passkey
// reads once its own settings have arrived. Past it, the page shows and a late
// card fills in where it stands.
export const SECTIONS_WAIT_MS = 2500;

/** @param {string} url @param {(v: any) => void} set */
const preloadInto = (url, set) =>
  api
    .get(url)
    .then((res) => set({ data: res.data }))
    .catch(() => set({ error: true }));

export default function AdminSettingsPage() {
  const t = useTranslations("admin");
  const tError = useTranslations("error");
  const { ask, question } = useAskFirst();
  const [settings, setSettings] = useState(null);
  // MEH-250 — pristine copy of what the server returned; compared to
  // `settings` to compute the diff for the confirm dialog + disable the
  // Save button when nothing has changed.
  const [originalSettings, setOriginalSettings] = useState(null);
  const [stored, setStored] = useState(null); // MEH-3625: as the server sent it, before the normalizing below
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [tests, setTests] = useState({});
  const { run, isBusy } = useAdminAction();
  const locale = useLocale();
  // MEH-509 PR2a — vacation mode is persisted in the same admin_settings
  // table but driven through the typed /admin/settings/vacation endpoint
  // so we never serialize a stale return_date when the toggle flips off.
  const [vacation, setVacation] = useState({ active: false, return_date: "" });
  const [vacationOriginal, setVacationOriginal] = useState({ active: false, return_date: "" });
  const [vacationSaving, setVacationSaving] = useState(false);
  const [vacationToast, setVacationToast] = useState(null);
  const [vacationError, setVacationError] = useState(null);
  // MEH-3818: the two cards' first reads, made here with the page's own so the
  // page appears once. Before, the checklist card opened as a one-line
  // «טוענת…» and grew to ~1,650px a beat later, pushing every card below it
  // down (0.55 layout shift on a slow phone). null = still reading.
  const [checklistPreload, setChecklistPreload] = useState(null);
  const [passkeyPreload, setPasskeyPreload] = useState(null);
  const [waitedEnough, setWaitedEnough] = useState(false);

  useEffect(() => {
    preloadInto("/admin/checklist-items?include_inactive=true", setChecklistPreload);
    preloadInto("/auth/passkey", setPasskeyPreload);
    const cap = setTimeout(() => setWaitedEnough(true), SECTIONS_WAIT_MS);
    return () => clearTimeout(cap);
  }, []);

  // A failed read is not «off»: the switch waits for the real state.
  const [vacationRead, setVacationRead] = useState("loading"); // loading | ok | failed
  const loadVacation = useCallback(() => {
    api
      .get("/admin/settings/vacation")
      .then((response) => {
        const next = {
          active: Boolean(response.data?.active),
          return_date: response.data?.return_date || "",
        };
        setVacation(next);
        setVacationOriginal(next);
        setVacationRead("ok");
      })
      .catch(() => setVacationRead("failed"));
  }, []);

  useEffect(() => {
    api
      .get("/admin/settings")
      .then((response) => {
        // Normalize boolean fields that some backends return as bool, not string
        setStored(response.data);
        const data = { ...response.data };
        data.friday_mode_override = (data.friday_mode_override === true || data.friday_mode_override === "true") ? "true" : "false";
        // Hydrate localStorage so isFridayMode() reflects the stored setting
        try {
          if (data.friday_mode_override === "true") {
            localStorage.setItem("friday_mode_override", "1");
          } else {
            localStorage.removeItem("friday_mode_override");
          }
        } catch { /* this browser's copy only: the server holds the setting she sees */ }
        setSettings(data);
        setOriginalSettings(data);
      })
      .catch(() => setLoadError(true));
    loadVacation();
  }, [attempt, loadVacation]);

  const retry = () => {
    setLoadError(false);
    setAttempt((n) => n + 1);
  };

  // One title for every state, as on the admin home (MEH-4467).
  const title = <PageTitle kind="tool">{t("settings.title")}</PageTitle>;
  const sectionsSettled = Boolean(checklistPreload && passkeyPreload) || waitedEnough;
  if (loadError || !settings || !sectionsSettled) {
    return (
      <div className="space-y-6 max-w-2xl">
        {title}
        {loadError ? (
          <AdminLoadError message={t("settings.load_error")} onRetry={retry} testId="admin-settings-load-error" />
        ) : (
          <SkeletonForm fields={6} label={t("common.loading")} />
        )}
      </div>
    );
  }

  const update = (key, value) => {
    setSettings({ ...settings, [key]: value });
    setSaved(false);
  };

  // MEH-250 — diff original vs current so we can show the admin
  // exactly what's about to change and refuse no-op saves.
  const changedKeys = originalSettings
    ? Object.keys(settings).filter((key) => settings[key] !== originalSettings[key])
    : [];
  const isDirty = changedKeys.length > 0;

  // The three settings this button saves, in the page's own words: the window
  // used to print the stored key and value («holiday_override_enabled: true»).
  /** @param {string} key */
  const settingName = (key) => {
    if (key === "holiday_override_key") return t("settings.fields.holiday_key_label");
    return t(key === "friday_mode_override" ? "settings.sections.friday_mode" : "settings.sections.holiday_active");
  };
  /** @param {string} key @param {string | null | undefined} value */
  const settingValue = (key, value) => {
    if (key !== "holiday_override_key") return t(value === "true" ? "settings.save.on" : "settings.save.off");
    return t(value ? `settings.fields.holiday_${value}` : "settings.fields.holiday_none");
  };

  const askToSave = () => {
    if (!isDirty) return;
    const summary = changedKeys
      .map((key) => `• ${settingName(key)}: ${settingValue(key, settings[key])}`)
      .join("\n");
    ask({ title: t("settings.save.confirm_prefix"), body: summary, confirm: t("settings.save.submit"), danger: false, run: save });
  };

  const save = async () => {
    setSaving(true);
    try {
      // MEH-3625: only what changed here, so another admin's switch stays.
      const changed = Object.fromEntries(changedKeys.map((key) => [key, settings[key]]));
      await api.put("/admin/settings", withSeen(changed, stored));
      setStored({ ...stored, ...changed });
      setOriginalSettings(settings);
      setSaved(true);
    } catch (err) {
      showToast.error(errorMessage(err, tError));
    } finally {
      setSaving(false);
    }
  };

  const vacationDirty =
    vacation.active !== vacationOriginal.active ||
    vacation.return_date !== vacationOriginal.return_date;
  const vacationCanSave =
    vacationDirty && (!vacation.active || Boolean(vacation.return_date));

  const saveVacation = async () => {
    if (!vacationCanSave) return;
    setVacationError(null);
    setVacationToast(null);
    setVacationSaving(true);
    try {
      const payload = vacation.active
        ? { active: true, return_date: vacation.return_date }
        : { active: false, return_date: null };
      const response = await api.post("/admin/settings/vacation", payload);
      const persisted = {
        active: Boolean(response.data?.active),
        return_date: response.data?.return_date || "",
      };
      setVacation(persisted);
      setVacationOriginal(persisted);
      setVacationToast(
        persisted.active
          ? t("settings.sections.vacation_saved_on", { date: formatDate(persisted.return_date, locale, "dayMonth") })
          : t("settings.sections.vacation_saved_off"),
      );
    } catch {
      setVacationError(t("settings.sections.vacation_error"));
    } finally {
      setVacationSaving(false);
    }
  };

  // MEH-4467: one check at a time per service; a double press sent it twice.
  const testService = (name) => run(name, async () => {
    const show = (result) => setTests((prev) => ({ ...prev, [name]: result }));
    show({ loading: true });
    try {
      show((await api.post(`/admin/settings/test/${name}`)).data);
    } catch (error) {
      show({ ok: false, error: error.message });
    }
  });

  return (
    <div className="space-y-6 max-w-2xl">
      {question}
      {title}

      {/* MEH-1399: the pre-approval review checklist, now DB-editable. Its own
          component — this file already carries a blanket max-lines-per-function
          disable, and a fifth stateful section here would make that disable
          load-bearing instead of historical. */}
      <ChecklistSettings preload={checklistPreload} />

      {/* MEH-3305: the signed-in admin's own passkeys + recovery codes. */}
      <PasskeySettings preload={passkeyPreload} />

      {/* MEH-1566: the notifications section (admin_email / admin_whatsapp)
          was removed — both inputs wrote admin_settings keys that nothing ever
          read. The real admin notification recipients are the env vars
          `settings.admin_email` + `settings.admin_whatsapp_to`
          (backend/app/config.py:85,64). */}

      {/* MEH-1555: the Freemium section (מחיר חודשי לפרמיום / מספר תמונות
          בחבילת חינם) was removed — both inputs wrote admin_settings keys that
          nothing ever read. The real gallery cap is the hardcoded `>= 3` in
          backend/app/routers/upload.py:101. */}

      <Card padding="lg" className="space-y-4">
        <Heading level={2} size={4}>
          {t("settings.sections.holiday")}
          <InfoTooltip
            content={t("settings.sections.holiday_tooltip")}
            label={t("settings.sections.holiday_tooltip_label")}
            position="bottom"
          />
        </Heading>
        <p className="text-xs text-muted">{t("settings.sections.holiday_hint")}</p>
        <div className="flex items-center justify-between">
          <span className="text-sm">{t("settings.sections.holiday_active")}</span>
          <Switch
            aria-label={t("settings.sections.holiday_active")}
            checked={settings.holiday_override_enabled === "true"}
            onClick={() => update("holiday_override_enabled", settings.holiday_override_enabled === "true" ? "false" : "true")}
          />
        </div>
        <Field label={t("settings.fields.holiday_key_label")}>
          <Select inline size="sm"
            value={settings.holiday_override_key || ""}
            onChange={(event) => update("holiday_override_key", event.target.value)}
            className="w-full"
          >
            <option value="">{t("settings.fields.holiday_none")}</option>
            {/* MEH-4351: the site region's holiday pack, in calendar order. */}
            {Object.keys(HOLIDAYS).map((key) => (
              <option key={key} value={key}>{t(`settings.fields.holiday_${key}`)}</option>
            ))}
          </Select>
        </Field>
      </Card>

      <Card padding="lg" className="space-y-4">
        <Heading level={2} size={4}>
          {t("settings.sections.friday_mode")}
          <InfoTooltip
            content={t("settings.sections.friday_tooltip")}
            label={t("settings.sections.friday_tooltip_label")}
            position="bottom"
          />
        </Heading>
        <p className="text-xs text-muted">
          {t("settings.sections.friday_hint")}
        </p>
        <div className="flex items-center justify-between">
          <span className="text-sm">{t("settings.sections.friday_active")}</span>
          <Switch
            aria-label={t("settings.sections.friday_active")}
            checked={settings.friday_mode_override === "true"}
            onClick={() => {
              const next = settings.friday_mode_override === "true" ? "false" : "true";
              update("friday_mode_override", next);
              // Sync to localStorage so isFridayMode() picks it up immediately
              if (next === "true") {
                localStorage.setItem("friday_mode_override", "1");
              } else {
                localStorage.removeItem("friday_mode_override");
              }
            }}
          />
        </div>
      </Card>

      {/* Right after the two cards it saves, the holiday and Friday mode
          (MEH-4467): the cards below save themselves or have nothing to save. */}
      <div className="flex items-center gap-3">
        <Button
          onClick={askToSave}
          disabled={saving || !isDirty}
          variant="primary" size="sm"
          title={isDirty ? undefined : t("settings.save.nothing_to_save_title")}
        >
          {saving ? t("settings.save.saving") : t("settings.save.submit")}
        </Button>
        {isDirty && !saving && (
          <span className="text-xs text-fg-muted">
            {t("settings.save.unsaved_count", { count: changedKeys.length })}
          </span>
        )}
        {saved && !isDirty && <InlineMessage as="span" tone="success">{t("common.saved_check")}</InlineMessage>}
      </div>

      {/* MEH-509 PR2a — vacation mode (state only; PR2b watchdog consumes it). */}
      <Card padding="lg" className="space-y-4">
        <Heading level={2} size={4}>
          {t("settings.sections.vacation")}
          <InfoTooltip
            content={t("settings.sections.vacation_tooltip")}
            label={t("settings.sections.vacation_tooltip_label")}
            position="bottom"
          />
        </Heading>
        <p className="text-xs text-muted">{t("settings.sections.vacation_hint")}</p>
        {vacationRead === "failed" ? <AdminLoadError onRetry={loadVacation} testId="admin-vacation-load-error" /> : (<>
        <div className="flex items-center justify-between">
          <span className="text-sm">{t("settings.sections.vacation_active")}</span>
          <Switch
            aria-label={t("settings.sections.vacation_active")}
            checked={vacation.active}
            disabled={vacationRead !== "ok"}
            onClick={() => {
              setVacationToast(null);
              setVacationError(null);
              setVacation({ ...vacation, active: !vacation.active });
            }}
          />
        </div>
        {vacation.active && (
          <DateField
            size="md"
            label={t("settings.sections.vacation_return_label")}
            value={vacation.return_date || ""}
            onChange={(v) => {
              setVacationToast(null);
              setVacationError(null);
              setVacation({ ...vacation, return_date: v });
            }}
          />
        )}
        <div className="flex items-center gap-3 flex-wrap">
          <Button
            onClick={saveVacation}
            disabled={vacationSaving || !vacationCanSave}
            variant="primary" size="sm" className="w-full sm:w-auto"
          >
            {vacationSaving ? t("settings.save.saving") : t("settings.sections.vacation_save")}
          </Button>
          {vacation.active && !vacation.return_date && (
            <InlineMessage as="span" size="xs">
              {t("settings.sections.vacation_date_required")}
            </InlineMessage>
          )}
          {vacationToast && (
            <InlineMessage as="span" tone="success">{vacationToast}</InlineMessage>
          )}
          {vacationError && (
            <InlineMessage as="span">{vacationError}</InlineMessage>
          )}
        </div>
        </>)}
      </Card>

      <Card padding="lg" className="space-y-3">
        <Heading level={2} size={4}>{t("settings.sections.tests")}</Heading>
        {[
          { key: "whatsapp", label: "WhatsApp" },
          { key: "cloudinary", label: "Cloudinary" },
        ].map(({ key, label }) => {
          const result = tests[key];
          let statusText = t("settings.tests.not_configured");
          if (result?.loading) statusText = t("settings.tests.testing");
          else if (result?.ok) statusText = t("settings.tests.connected");
          return (
            <div key={key} className="flex items-center justify-between gap-3 border-b border-border last:border-0 pb-2 last:pb-0">
              <span className="text-sm">{label}</span>
              <div className="flex items-center gap-3">
                {result && (
                  <InlineMessage as="span" size="xs" tone={testTone(result)}>
                    {statusText}
                  </InlineMessage>
                )}
                <Button variant="primary" size="sm"
                  aria-label={`${t("settings.tests.test_btn")} ${label}`}
                  onClick={() => testService(key)}
                  busy={isBusy(key)}
                >
                  {t("settings.tests.test_btn")}
                </Button>
              </div>
            </div>
          );
        })}
      </Card>

      <Card padding="lg">
        <Heading level={2} size={4} className="mb-2">{t("settings.sections.categories")}</Heading>
        <p className="text-sm text-muted mb-3">{t("settings.sections.categories_hint")}</p>
        <Link href="/admin/content" className="tap-area text-primary text-sm hover:underline">
          {t("settings.sections.categories_link")}
        </Link>
      </Card>
    </div>
  );
}

// A test still running is news, not a failure.
function testTone(result) {
  if (result.loading) return "info";
  return result.ok ? "success" : "error";
}

function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-xs text-muted mb-1 block">{label}</span>
      {children}
    </label>
  );
}
