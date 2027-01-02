// @ts-check
"use client";

/**
 * KashrutCertReading — what the AI read on a certificate, inside the admin's
 * «אישור תג כשרות» dialog (MEH-4238, Sapir 03/12/2026).
 *
 * Asks POST /admin/kashrut/read-cert once when it mounts, shows issuer,
 * level, the printed business name and expiry, and hands a usable expiry to
 * the dialog (onExpiry) so the admin does not type it. Advisory only: the
 * admin still checks the certificate and presses «אשרי» herself (LOCK:
 * manual approval).
 *
 * States: reading · read clean · read with warnings (name mismatch / unclear,
 * expired, not a certificate, no date, uncertain date) · failed (the server's
 * Hebrew detail; the admin types the date as before). No cert_url → nothing.
 *
 * Does NOT: approve, or overwrite a date the admin typed: onExpiry decides and
 * returns whether it applied the date, and «התאריך מולא» shows only then.
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { KashrutCertReadingSchema } from "@/lib/api-responses-admin";
import { defaultCodeResolver, detailToMessage } from "@/lib/errors";
import InlineMessage from "@/components/ui/InlineMessage";
import Box from "@/components/ui/Box";

/** @param {Record<string, any>} r */
function warningKeys(r) {
  const keys = [];
  // A product's printed stamp gets its own sentence: it is not the
  // business's certificate, and the badge needs that certificate.
  if (r.packaging_stamp) keys.push("packaging_stamp");
  else if (!r.is_certificate) keys.push("not_cert");
  if (r.name_match === "mismatch") keys.push("name_mismatch");
  if (r.name_match === "unclear") keys.push("name_unclear");
  if (r.expired) keys.push("expired");
  else if (r.expires_on && !r.expiry_in_range) keys.push("out_of_range");
  if (!r.expires_on) keys.push("no_date");
  else if (r.expiry_uncertain) keys.push("date_uncertain");
  return keys;
}

/** @param {{ label: string, value?: string | null }} props */
function Row({ label, value }) {
  return (
    <div className="flex gap-2">
      <dt className="text-fg-muted shrink-0">{label}:</dt>
      <dd className="font-medium">{value || "—"}</dd>
    </div>
  );
}

/** @param {{ producerId: string, certUrl?: string | null, onExpiry: (iso: string) => boolean }} props */
export default function KashrutCertReading({ producerId, certUrl, onExpiry }) {
  const t = useTranslations("admin.kashrut.cert_reading");
  const tErr = useTranslations("error");
  const [state, setState] = useState(/** @type {{ status: string, data?: any, error?: string, filled?: boolean }} */ ({ status: "reading" }));
  // The reading arrives seconds later: call the caller's LATEST onExpiry, so
  // it sees a date she typed meanwhile (and keeps it).
  const onExpiryRef = useRef(onExpiry);
  useEffect(() => { onExpiryRef.current = onExpiry; });

  useEffect(() => {
    if (!certUrl) return undefined;
    let live = true;
    api
      .post("/admin/kashrut/read-cert", { producer_id: producerId, cert_url: certUrl })
      .then((r) => {
        if (!live) return;
        const parsed = KashrutCertReadingSchema.safeParse(r.data);
        if (!parsed.success) {
          setState({ status: "failed", error: t("failed") });
          return;
        }
        const filled = Boolean(parsed.data.expiry_in_range && parsed.data.expires_on)
          && onExpiryRef.current(/** @type {string} */ (parsed.data.expires_on));
        setState({ status: "read", data: parsed.data, filled });
      })
      .catch((error) => {
        if (!live) return;
        // The route's own coded sentence (error.api.kashrut_cert_*), else ours.
        const said = detailToMessage(error?.response?.data?.detail, defaultCodeResolver(tErr));
        setState({ status: "failed", error: said || t("failed") });
      });
    return () => { live = false; };
    // t is stable for the page; the read runs once per certificate.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t is stable for the page; the read runs once per certificate
  }, [producerId, certUrl]);

  if (!certUrl) return null;
  if (state.status === "reading") {
    return <p className="text-sm text-fg-muted mb-3" role="status" data-testid="cert-reading">{t("reading")}</p>;
  }
  if (state.status === "failed") {
    return <InlineMessage tone="info" size="sm" className="mb-3 block">{state.error}</InlineMessage>;
  }
  const r = state.data;
  const warnings = warningKeys(r);
  return (
    <Box corner="card" className="mb-3 p-3 text-sm" data-testid="cert-reading-result">
      <p className="font-medium mb-2">{t("title")}</p>
      <dl className="space-y-1">
        <Row label={t("issuer")} value={r.issuer} />
        <Row label={t("level")} value={r.level} />
        <Row label={t("business_name")} value={r.business_name} />
        <Row label={t("expires_on")} value={r.expires_on ? r.expires_on.split("-").reverse().join("/") : null} />
      </dl>
      {warnings.length > 0 && (
        <ul className="mt-2 space-y-1">
          {warnings.map((k) => (
            <li key={k}>
              <InlineMessage tone="error" size="xs">{t(`warn.${k}`)}</InlineMessage>
            </li>
          ))}
        </ul>
      )}
      {state.filled && <p className="mt-2 text-xs text-fg-muted">{t("filled")}</p>}
    </Box>
  );
}
