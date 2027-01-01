// @ts-check
"use client";

/**
 * Module:   AdminKashrutPanel
 * Purpose:  Attach a certificate the business sent the admin (kashrut, organic,
 *           olive oil) and turn its badge on, from the business's admin edit page. For businesses
 *           with no owner account, which cannot file the request themselves.
 * Touches:  POST /upload/kashrut-cert (the photo) ·
 *           POST /admin/producers/{id}/kashrut {badge_code, cert_url, expires_on}.
 * Does NOT: approve or revoke an owner's request — that is /admin/kashrut; or
 *           decide the expiry rule — services/kashrut_grant.py.
 * Related:  app/[locale]/producer/dashboard/edit/cards/KashrutCard.jsx (the
 *           owner's side of the same upload) · AdminVerifiedPanel.jsx (shape).
 * History:  MEH-3081 (creation): 19 businesses wrote «כשר» in their about text,
 *           18 had no account, and no screen could attach their certificate.
 *           MEH-4159 chunk B: organic and olive-oil certificates too. They
 *           never join the kashrut strip; each keeps its own expiry.
 */

import { useState } from "react";
import KashrutCertReading from "@/components/admin/KashrutCertReading";
import { useTranslations } from "next-intl";
import { SealCheck } from "@phosphor-icons/react";
import api from "@/lib/api";
import { KashrutGrantSchema } from "@/lib/api-responses-admin";
import { detailToMessage } from "@/lib/errors";
import useImageUpload from "@/lib/image-upload";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import DateField from "@/components/ui/DateField";
import InlineMessage from "@/components/ui/InlineMessage";
import KashrutBadgeStrip from "@/components/KashrutBadgeStrip";
import { CERT_CODES, KASHRUT_CODES, MAX_SUPERVISOR_NAME, OTHER_SUPERVISOR, SUPERVISOR_REQUEST_CODES, isSupervisorCode, useBadgeCodeLabel } from "@/lib/use-badge-code-label";
import { isKashrutCurrent } from "@/lib/badges";
import { uiNames } from "@/components/ui/UiNames";


/**
 * @param {{
 *   producerId: string,
 *   kind?: string,
 *   badges?: string[] | null,
 *   verifiedAt?: string | null,
 *   expiresAt?: string | null,
 * }} props
 */
export default function AdminKashrutPanel({ producerId, kind = "producer", badges = [], verifiedAt = null, expiresAt = null }) {
  const t = useTranslations("admin.producers.kashrut_grant");
  // The owner card's strings, where the words are the same (messages-hygiene).
  const tOwner = useTranslations("dashboard.producer.kashrut");
  const [state, setState] = useState({ badges: badges || [], verifiedAt, expiresAt });
  const form = useGrantForm(producerId, t, tOwner, setState);
  // ADR-036: an organizer's certificate is never served publicly; the server
  // answers 409, so the panel is not offered at all.
  if (kind === "organizer") return null;
  // An expired badge is not shown on the page either, so it reads as «none»
  // here — renewal is the likeliest reason to open this panel.
  const current =
    state.badges.length > 0 &&
    isKashrutCurrent({ kashrut_verified_at: state.verifiedAt, kashrut_expires_at: state.expiresAt });

  return (
    <Card as="section" padding="wide" data-testid="kashrut-grant-panel" className="mb-6 max-w-4xl">
      <Heading level={2} size={3} className="mb-2 text-primary flex items-center gap-2">
        <SealCheck size={20} aria-hidden="true" /> {t("heading")}
      </Heading>
      <p className="text-sm text-muted mb-4">{uiNames(t("intro"))}</p>
      {current ? (
        <KashrutBadgeStrip badges={state.badges} verified_at={state.verifiedAt} expires_at={state.expiresAt} />
      ) : (
        <p className="text-sm mb-4" data-testid="kashrut-grant-none">{t("none")}</p>
      )}
      <GrantForm form={form} t={t} tOwner={tOwner} producerId={producerId} />
    </Card>
  );
}

/**
 * @param {string} producerId
  * @param {(k: string) => string} t
 * @param {(k: string) => string} tOwner
 * @param {(fn: (s: any) => any) => void} setState
 */
function useGrantForm(producerId, t, tOwner, setState) {
  const [code, setCode] = useState("");
  const [bodyName, setBodyName] = useState(""); // MEH-4467: a body off the list
  const [certUrl, setCertUrl] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  // MEH-4238: true while the date on screen came from the AI reading, so a
  // new photo replaces it and a typed date is never overwritten.
  const [dateFromCert, setDateFromCert] = useState(false);
  const typeDate = (/** @type {string} */ v) => { setExpiresOn(v); setDateFromCert(false); };
  const fillFromCert = (/** @type {string} */ iso) => {
    if (expiresOn && !dateFromCert) return false;
    setExpiresOn(iso);
    setDateFromCert(true);
    return true;
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [done, setDone] = useState(false);

  const { uploading, pick } = useImageUpload({ to: "kashrutCert", words: { failed: tOwner("upload_error") }, onError: setError });
  const busy = uploading || saving;
  const upload = (/** @type {any} */ e) =>
    pick(e, (url) => {
      // A date the previous photo's reading filled belongs to that photo.
      if (dateFromCert) typeDate("");
      setCertUrl(url);
    });

  const needsName = code === OTHER_SUPERVISOR;
  const submit = async () => {
    setSaving(true);
    setError(null);
    setDone(false);
    try {
      const r = await api.post(`/admin/producers/${producerId}/kashrut`, {
        badge_code: code,
        cert_url: certUrl,
        expires_on: expiresOn,
        ...(needsName ? { supervisor_name: bodyName.trim() } : {}),
      });
      const granted = KashrutGrantSchema.safeParse(r.data); // rule 19
      if (!granted.success) throw new Error("unexpected grant response");
      setState(await readBack(producerId, granted.data.badge_code));
      setCode("");
      setCertUrl("");
      setBodyName("");
      typeDate("");
      setDone(true);
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("error"));
    } finally {
      setSaving(false);
    }
  };

  const ready = Boolean(code && certUrl && expiresOn && (!needsName || bodyName.trim())) && !busy;
  return { code, setCode, bodyName, setBodyName, needsName, certUrl, expiresOn, setExpiresOn: typeDate, fillFromCert, busy, error, done, upload, submit, ready };
}

/**
 * @param {{ form: ReturnType<typeof useGrantForm>, t: (k: string) => string, tOwner: (k: string) => string, producerId: string }} props
 */
function GrantForm({ form, t, tOwner, producerId }) {
  const labelOf = useBadgeCodeLabel();
  const tApprove = useTranslations("admin.kashrut.approve_modal");
  const tSupervisors = useTranslations("dashboard.producer.supervisors");
  const tFilters = useTranslations("filters.sheet");
  return (
    <div className="mt-4 space-y-3 border-t border-border pt-4">
      <Select
        label={t("badge_label")}
        value={form.code}
        onChange={(e) => form.setCode(e.target.value)}
        data-testid="kashrut-grant-code"
        className="sm:w-64"
        disabled={form.busy}
      >
        <option value="">{t("badge_placeholder")}</option>
        <optgroup label={tFilters("group_kashrut")}>
          {KASHRUT_CODES.map((c) => <option key={c} value={c}>{labelOf(c)}</option>)}
        </optgroup>
        <optgroup label={t("group_certificates")}>
          {CERT_CODES.map((c) => <option key={c} value={c}>{labelOf(c)}</option>)}
        </optgroup>
        <optgroup label={t("group_supervisors")}>
          {SUPERVISOR_REQUEST_CODES.map((c) => <option key={c} value={c}>{labelOf(c)}</option>)}
        </optgroup>
      </Select>
      {form.needsName && (
        <Input
          label={tSupervisors("name_label")}
          value={form.bodyName}
          onChange={(e) => form.setBodyName(e.target.value)}
          maxLength={MAX_SUPERVISOR_NAME}
          disabled={form.busy}
          data-testid="kashrut-grant-body-name"
          className="sm:w-64"
        />
      )}
      {isSupervisorCode(form.code) && (
        <p className="text-xs text-fg-muted" data-testid="grant-supervisor-hint">{tApprove("supervisor_hint")}</p>
      )}
      <CertUpload form={form} t={t} tOwner={tOwner} />
      {/* MEH-4238: the AI reads the photo she just uploaded and fills the date. */}
      {form.certUrl && (
        <KashrutCertReading
          key={form.certUrl}
          producerId={producerId}
          certUrl={form.certUrl}
          onExpiry={form.fillFromCert}
        />
      )}
      <DateField
        size="md"
        label={t("expires_label")}
        value={form.expiresOn}
        onChange={form.setExpiresOn}
        testId="kashrut-grant-expires"
        block={false}
        className="w-full sm:w-64"
        disabled={form.busy}
      />
      {/* MEH-4159: a lab analysis usually carries no printed expiry. */}
      {form.code === "olive-oil-lab" && (
        <p className="text-xs text-fg-muted" data-testid="grant-lab-hint">{tApprove("lab_hint")}</p>
      )}
      <Button type="button" variant="primary" size="sm" onClick={form.submit} disabled={!form.ready} data-testid="kashrut-grant-submit">
        {form.busy ? tOwner("submitting") : t("submit")}
      </Button>
      {form.done && <InlineMessage tone="success" data-testid="kashrut-grant-done">{t("done")}</InlineMessage>}
      {form.error && <InlineMessage data-testid="kashrut-grant-error">{form.error}</InlineMessage>}
    </div>
  );
}

/**
 * The server's state after a grant: the expiry may be an earlier live badge's.
 * Its own try — a failed re-read after a 201 must not read as a failed grant
 * (a retry would write a second approved row).
 * @param {string} producerId
 * @param {string} code
 */
async function readBack(producerId, code) {
  // MEH-4159: a certificate badge is not kashrut, so it never joins the strip;
  // nor does a supervising body (MEH-4467).
  const added = KASHRUT_CODES.includes(code) ? [code] : [];
  try {
    const res = await api.get(`/admin/producers/${producerId}`);
    const p = res.data || {};
    return () => ({ badges: p.kashrut_badges || added, verifiedAt: p.kashrut_verified_at, expiresAt: p.kashrut_expires_at });
  } catch {
    if (!added.length) return (/** @type {any} */ s) => s;
    return (/** @type {any} */ s) => ({ ...s, badges: [...new Set([...s.badges, code])], verifiedAt: new Date().toISOString() });
  }
}

/** @param {{ form: ReturnType<typeof useGrantForm>, t: (k: string) => string, tOwner: (k: string) => string }} props */
function CertUpload({ form, t, tOwner }) {
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium block">{t("cert_label")}</span>
      <div className="flex items-center gap-3">
        {form.certUrl && (
          /* raw img: an admin-only preview of the photo she just uploaded. */
          /* eslint-disable-next-line @next/next/no-img-element -- the uploaded certificate as the admin will approve it, a 64 px check */
          <img src={form.certUrl} alt={t("cert_label")} className="w-16 h-16 rounded-sm object-cover border border-border" />
        )}
        <label className="inline-flex items-center gap-2 text-sm font-medium text-primary cursor-pointer">
          <input type="file" accept="image/*" className="sr-only" onChange={form.upload} disabled={form.busy} data-testid="kashrut-grant-file" />
          <span aria-live="polite">{form.certUrl ? tOwner("upload_replace_cta") : tOwner("upload_cta")}</span>
        </label>
      </div>
    </div>
  );
}
