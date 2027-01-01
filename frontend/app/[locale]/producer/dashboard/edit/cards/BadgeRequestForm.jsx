// @ts-check
"use client";

/**
 * Module:   producer/dashboard/edit/cards/BadgeRequestForm
 * Purpose:  The form both certificate cards share: pick a badge, attach a
 *           photo of the document, send it for review.
 * Touches:  POST /upload/kashrut-cert · POST /producers/me/kashrut-request.
 * Does NOT: read or list the requests (each card does, with useBadgeRequests
 *           below), or approve one (app/[locale]/admin/kashrut/page.js).
 * Related:  KashrutCard.jsx · CertBadgesCard.jsx (the two callers).
 * History:  MEH-1167 (written inside KashrutCard); MEH-4159 chunk B moved it
 *           here when organic and olive-oil certificates needed the same form.
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Warning, CheckCircle } from "@phosphor-icons/react";
import api from "@/lib/api";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { MAX_SUPERVISOR_NAME, OTHER_SUPERVISOR, useBadgeCodeLabel } from "@/lib/use-badge-code-label";
import { detailToMessage } from "@/lib/errors";
import AiNotice from "@/components/AiNotice";
import useImageUpload from "@/lib/image-upload";
import Button, { buttonLook } from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import StatePill from "@/components/ui/StatePill";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @typedef {{ id: string, badge_code: string, cert_url?: string | null,
 *   supervisor_name?: string | null, status: string, notes?: string | null, expires_on?: string | null,
 *   created_at: string }} BadgeRequest
 */

/**
 * The owner's own requests for the given codes. `loaded` is false until an
 * answer arrived: "no request" is unknown until then, not missing. A failed
 * read is non-blocking, the form still works.
 * @param {string[]} codes
 */
export function useBadgeRequests(codes) {
  // Bumped after a submit, so the list re-reads (the old list stays meanwhile).
  const [version, setVersion] = useState(0);
  const read = useKeyedRead(String(version), () =>
    api
      .get("/producers/me/kashrut-requests")
      .then((r) => /** @type {BadgeRequest[]} */ (Array.isArray(r.data) ? r.data : [])),
  );
  return {
    requests: (read.data ?? []).filter((r) => codes.includes(r.badge_code)),
    loaded: read.data !== null,
    reload: () => setVersion((n) => n + 1),
  };
}

/**
 * MEH-4467: two bodies off the list share one code, so their typed names tell
 * them apart. Every other badge has no name.
 * @param {BadgeRequest} a
 * @param {BadgeRequest} b
 */
export const isSameBadge = (a, b) =>
  a.badge_code === b.badge_code && (a.supervisor_name ?? "") === (b.supervisor_name ?? "");

/**
 * A request is history once a newer one for the same badge exists.
 * @param {BadgeRequest[]} requests
 * @param {BadgeRequest} r
 */
export function hasNewerRequest(requests, r) {
  return requests.some(
    (o) => o.id !== r.id && isSameBadge(o, r) && o.created_at > r.created_at,
  );
}

/**
 * One request: badge name, status chip, and the reason when there is one.
 * @param {{ label: string, status: string, tone: import("@/components/ui/StatePill").StatusTone, note?: string | null }} props
 */
export function BadgeRequestRow({ label, status, tone, note }) {
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">{label}</span>
      <StatePill tone={tone}>{status}</StatePill>
      {note && <span className="text-xs text-fg-muted">{uiNames(note)}</span>}
    </li>
  );
}

/**
 * @param {{ needsPhoto: boolean, onSent: () => void, idPrefix: string, text: { placeholder: string, photoHint?: string, nameHint?: string } }} options
 * @param {(k: string) => string} t
 */
function useRequestForm({ needsPhoto, onSent, idPrefix, text }, t) {
  const [badgeCode, setBadgeCode] = useState("");
  const [certUrl, setCertUrl] = useState("");
  const [bodyName, setBodyName] = useState(""); // MEH-4467: a body off the list
  const needsName = badgeCode === OTHER_SUPERVISOR;
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  const { uploading, pick } = useImageUpload({ to: "kashrutCert", words: { failed: t("upload_error") }, onError: (m) => setError(m ?? "") });
  const upload = (/** @type {any} */ e) => {
    if (e.target.files?.[0]) setSubmitted(false);
    return pick(e, setCertUrl);
  };

  const stopAt = (/** @type {string} */ id, /** @type {string} */ message) => {
    setError(message);
    document.getElementById(id)?.focus();
  };
  const submit = async () => {
    // Not while a photo uploads: the request would leave without it.
    if (uploading) return;
    if (!badgeCode) return stopAt(`${idPrefix}-badge-select`, text.placeholder);
    if (needsName && !bodyName.trim()) return stopAt(`${idPrefix}-body-name`, text.nameHint || text.placeholder);
    if (needsPhoto && !certUrl) return stopAt(`${idPrefix}-cert-input`, text.photoHint || t("upload_label"));
    setSubmitting(true);
    setError("");
    try {
      await api.post("/producers/me/kashrut-request", {
        badge_code: badgeCode,
        cert_url: certUrl || null,
        ...(needsName ? { supervisor_name: bodyName.trim() } : {}),
      });
      setSubmitted(true);
      setBadgeCode("");
      setCertUrl("");
      setBodyName("");
      onSent();
    } catch (err) {
      // 409 duplicate-pending surfaces the backend Hebrew detail inline.
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("error_submit"));
    } finally {
      setSubmitting(false);
    }
  };

  return {
    badgeCode, certUrl, bodyName, needsName, uploading, submitting, submitted, error, upload, submit,
    pick: (/** @type {string} */ code) => { setBadgeCode(code); setSubmitted(false); setError(""); },
    typeName: (/** @type {string} */ name) => { setBodyName(name); setSubmitted(false); setError(""); },
    dirty: Boolean(badgeCode || certUrl || bodyName),
  };
}

/** @param {{ form: ReturnType<typeof useRequestForm>, t: (k: string) => string, idPrefix: string, required: boolean }} props */
function PhotoField({ form, t, idPrefix, required }) {
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium block">
        {t("upload_label")}
        {required && <span className="text-error" aria-hidden="true">{" *"}</span>}
      </span>
      <div className="flex items-center gap-3">
        {form.certUrl && (
          /* raw img: certificate upload preview, same mixed provenance as the
             photo cards (upload.py:115). */
          /* eslint-disable-next-line @next/next/no-img-element -- the owner's own certificate photo as uploaded, a 64 px check before sending */
          <img
            src={form.certUrl}
            alt={t("upload_label")}
            className="w-16 h-16 rounded-sm object-cover border border-border"
          />
        )}
        <label className={`${buttonLook("outlined", "sm")} cursor-pointer focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2`}>
          <input
            type="file"
            id={`${idPrefix}-cert-input`}
            accept="image/*"
            className="sr-only"
            onChange={form.upload}
            disabled={form.uploading}
            required={(required && !form.certUrl) || undefined}
            data-testid={`${idPrefix}-cert-input`}
          />
          <span aria-live="polite">
            {form.uploading
              ? t("uploading")
              : form.certUrl
                ? t("upload_replace_cta")
                : t("upload_cta")}
          </span>
        </label>
      </div>
    </div>
  );
}

/**
 * @param {{
 *   idPrefix: string,
 *   codes: string[],
 *   text: { select: string, placeholder: string, success: string, photoHint?: string, nameLabel?: string, nameHint?: string },
 *   needsPhoto?: boolean,
 *   reportDirty: (key: string, dirty: boolean) => void,
 *   onSent: () => void,
 * }} props `idPrefix` also names the card in the page's unsaved-work map.
 */
export default function BadgeRequestForm({ idPrefix, codes, text, needsPhoto = false, reportDirty, onSent }) {
  const t = useTranslations("dashboard.producer.kashrut");
  const labelOf = useBadgeCodeLabel();
  const form = useRequestForm({ needsPhoto, onSent, idPrefix, text }, t);

  // A half-filled request form counts as unsaved work (page-level aggregate).
  useEffect(() => {
    reportDirty(idPrefix, form.dirty);
    return () => reportDirty(idPrefix, false);
  }, [idPrefix, form.dirty, reportDirty]);

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <Select
        tone="tinted"
        label={text.select}
        required
        id={`${idPrefix}-badge-select`}
        value={form.badgeCode}
        onChange={(e) => form.pick(e.target.value)}
        data-testid={`${idPrefix}-badge-select`}
      >
        <option value="">{text.placeholder}</option>
        {codes.map((code) => (
          <option key={code} value={code}>{labelOf(code)}</option>
        ))}
      </Select>
      {form.needsName && (
        <Input
          label={text.nameLabel}
          required
          id={`${idPrefix}-body-name`}
          value={form.bodyName}
          maxLength={MAX_SUPERVISOR_NAME}
          onChange={(e) => form.typeName(e.target.value)}
          data-testid={`${idPrefix}-body-name`}
        />
      )}
      <PhotoField form={form} t={t} idPrefix={idPrefix} required={needsPhoto} />
      <AiNotice kind="certificate" testId={`${idPrefix}-notice`} />
      {text.photoHint && form.badgeCode && !form.certUrl && !form.error && (
        <p className="text-xs text-fg-muted" data-testid={`${idPrefix}-photo-hint`}>{text.photoHint}</p>
      )}
      <Button onClick={form.submit} disabled={form.submitting || form.uploading} variant="primary" size="sm" className="w-full sm:w-auto">
        <span aria-live="polite" aria-atomic="true">
          {form.submitting ? t("submitting") : t("submit_cta")}
        </span>
      </Button>
      {form.error && (
        <InlineMessage size="xs" className="flex items-start gap-1.5">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
          {form.error}
        </InlineMessage>
      )}
      {form.submitted && !form.error && (
        <p
          className="flex items-center gap-1.5 text-xs text-primary"
          role="status"
          data-testid={`${idPrefix}-submit-success`}
        >
          <CheckCircle size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          {text.success}
        </p>
      )}
    </div>
  );
}
