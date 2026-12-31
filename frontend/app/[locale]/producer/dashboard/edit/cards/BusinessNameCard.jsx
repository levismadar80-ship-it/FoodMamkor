"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/BusinessNameCard
 * Purpose:  Business-name change form: a name the AI approves is live at once, any other waits for an admin.
 * Does NOT: write `name` directly: the backend removed it from the writable fields (MEH-1851).
 * Related:  ../cards.jsx (re-exports this, so existing imports keep working);
 *           ../page.js (renders the cards).
 * History:  MEH-3152 — moved VERBATIM out of edit/cards.jsx (2,618 lines) into
 *           its own file; the per-change history is in the comments below. MEH-1872 (30/12/2026): the server's
 *           `status` says whether the name is live or waits.
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { detailToMessage } from "@/lib/errors";
import Input from "@/components/ui/Input";
import { SkeletonForm } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import SHARED from "@/lib/server-constants.json";
import { useMissingFields } from "@/lib/use-missing-fields";

// ============================================================
// MEH-1872 — business-name editor with re-moderation.
//
// The ONLY card here that does not write its field. Every sibling PUTs to
// /producers/me and the value moves; this one POSTs a request, and the server
// answers `approved` (the AI approved, the name is live: Sapir 30/12/2026) or
// `pending` (the public name stays where it was until an admin approves).
//
// That difference is the feature, not an implementation detail: MEH-1851
// removed `name` from _PRODUCER_WRITABLE_FIELDS because a plain setattr let an
// approved business silently become a different business, against the DNA-LOCK
// "every business is approved by hand". So the two answers must not look alike:
// an owner whose name waits and who reads "saved" will go looking for it on
// her public page.
//
// One open request at a time (the backend returns 409); when one is pending we
// render the pending state and no form, so the 409 is unreachable from the UI
// rather than merely handled.
//
// Touches: POST + GET /producers/me/name-change-requests.
// ============================================================
/** @param {{ profile: any, onRenamed?: (name: string) => void }} props */
export function BusinessNameCard({ profile, onRenamed }) {
  const t = useTranslations("dashboard.producer.name_change");
  const tMissing = useTranslations("forms.missing");
  const [requestedName, setRequestedName] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(null);
  // The last request, when the answer to it was no.
  const [refused, setRefused] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [justSent, setJustSent] = useState(false);
  // The name that just went live, "" when none did.
  const [liveName, setLiveName] = useState("");
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get("/producers/me/name-change-requests")
      .then((r) => {
        if (!alive) return;
        const list = Array.isArray(r.data) ? r.data : [];
        // A request she sent while this was read stays.
        setPending((sent) => sent || list.find((x) => x.status === "pending") || null);
        setLoadFailed(false);
        // Newest first from the server: an older «no» before a later answer is history.
        setRefused(list[0]?.status === "rejected" ? list[0] : null);
      })
      .catch(() => {
        // A failed history read must not present as "no pending request" —
        // that would offer a form whose submit is guaranteed to 409. Leave
        // `pending` null but surface the error so the state is legible.
        if (alive) setLoadFailed(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [attempt]);

  const trimmed = requestedName.trim();
  const unchanged = trimmed === (profile?.name || "").trim();
  const missing = useMissingFields([
    { id: "name-change-input", problem: trimmed.length < 2 ? tMissing("business_name") : unchanged && t("same_name_hint") },
  ]);

  const submit = async (e) => {
    e.preventDefault();
    if (saving || missing.stop()) return;
    setSaving(true);
    setError("");
    try {
      const r = await api.post("/producers/me/name-change-requests", {
        requested_name: trimmed,
        reason: reason.trim() || null,
      });
      const live = r.data?.status === "approved";
      setPending(live ? null : r.data);
      setRefused(null);
      setJustSent(!live);
      setLiveName(live ? r.data.requested_name : "");
      if (live) onRenamed?.(r.data.requested_name);
      setRequestedName("");
      setReason("");
      showToast.success(t(live ? "live_toast" : "sent_toast"));
    } catch (err) {
      setError(detailToMessage(err.response?.data?.detail) || t("submit_error"));
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <SkeletonForm fields={2} label={t("loading")} />;

  return (
    <div className="space-y-4" data-testid="name-change-card">
      <p className="text-sm text-fg-muted">{t("intro")}</p>

      {/* Current name is shown read-only so the comparison the owner is about
          to request is visible without leaving the card. Text with no box: a box above
          the real field read as a second field (docs/DESIGN.md). */}
      <div>
        <p className="text-sm font-semibold text-text mb-1">{t("current_label")}</p>
        <p
          className="break-words text-base font-bold text-text"
          data-testid="name-change-current"
        >
          {profile?.name}
        </p>
      </div>

      {(justSent || liveName) && (
        <div
          className="bg-green-50 border border-primary rounded-md p-4 text-sm text-text"
          role="status"
          data-testid={liveName ? "name-change-live" : "name-change-sent"}
        >
          {liveName ? t("live_confirmation", { name: liveName }) : t("sent_confirmation")}
        </div>
      )}

      {pending ? (
        <div
          className="bg-warning-50 border border-warning-300 rounded-md p-4 space-y-1"
          role="status"
          data-testid="name-change-pending"
        >
          <p className="text-sm font-semibold text-text">{t("pending_heading")}</p>
          <p className="text-sm text-fg-muted">
            {t("pending_detail", { name: pending.requested_name })}
          </p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3" data-testid="name-change-form">
          {refused && (
            <div className="bg-warning-50 border border-warning-300 rounded-md p-4 space-y-1" data-testid="name-change-refused">
              <p className="text-sm font-semibold text-text">{t("refused_heading")}</p>
              <p className="text-sm text-fg-muted">{t("refused_detail", { name: refused.requested_name })}</p>
            </div>
          )}
          <Input
            id="name-change-input"
            error={missing.of("name-change-input")}
            label={t("requested_label")}
            helperText={t("requested_where")}
            value={requestedName}
            onChange={(e) => setRequestedName(e.target.value)}
            placeholder={t("requested_placeholder")}
            {...serverTextLimit(SHARED.field_max.ProducerNameChangeRequestCreate.requested_name)}
            data-testid="name-change-input"
          />
          <Input
            label={t("reason_label")}
            helperText={t("reason_where")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("reason_placeholder")}
            {...serverTextLimit(SHARED.field_max.ProducerNameChangeRequestCreate.reason)}
            data-testid="name-change-reason"
          />
          {unchanged && trimmed.length > 0 && !missing.of("name-change-input") && (
            <p className="text-sm text-fg-muted">{t("same_name_hint")}</p>
          )}
          {loadFailed && (
            <ListLoadError inline message={t("load_error")} onRetry={() => { setLoadFailed(false); setAttempt((n) => n + 1); }} testId="name-change-load-error" />
          )}
          {error && (
            <InlineMessage data-testid="name-change-error">
              {error}
            </InlineMessage>
          )}
          <ActionRow>
            <Button
              type="submit"
              disabled={saving}
              variant="primary" size="sm"
              data-testid="name-change-submit"
            >
              {saving ? t("submitting") : t("submit_cta")}
            </Button>
          </ActionRow>
        </form>
      )}
    </div>
  );
}
