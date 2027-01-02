// @ts-check
/**
 * Module:   AdminIdentityMatchesPanel
 * Purpose:  On a business's admin edit page, on demand: every other page that
 *           shares a phone, email, Instagram, website or Facebook with this one
 *           (any status, with an owner or without), and — where the server
 *           allows it — merging a never-public page that has its own owner into
 *           this page, behind an in-page confirmation (MEH-3885).
 * Touches:  GET  /admin/producers/{id}/identity-matches
 *           POST /admin/producers/{id}/merge-owned (routers/admin_owned_merge.py).
 * Does NOT: decide what matches or what may merge (the server sends
 *           `can_merge` and the reason when not), merge an ownerless draft
 *           (AdminDraftTwin.jsx on the list does that), or load before the
 *           admin asks (the check reads every business, Fable review).
 * Related:  AdminMatchLine.jsx (the line, shared with AdminDuplicateMatches.jsx) ·
 *           app/[locale]/admin/producers/AdminDraftTwin.jsx (reason labels).
 * History:  MEH-3885 (creation).
 */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { IdentityMatchesSchema, OwnedMergeSchema } from "@/lib/api-responses-admin";
import { showToast } from "@/lib/toast";
import ActionRow from "@/components/ui/ActionRow";
import Box from "@/components/ui/Box";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import AdminLoadError from "@/components/admin/AdminLoadError";
import AdminMatchLine from "@/components/admin/AdminMatchLine";
import { SkeletonRows } from "@/components/Skeleton";

// A merge moves rows and deletes a business; give it longer than a read.
const MERGE_TIMEOUT_MS = 30000;
// Content moves in only while this page is before review (owned_merge_policy).
const FILL_STATUSES = ["draft", "pending"];

/**
 * @typedef {{ producer_id: string, name: string, status?: string | null,
 *   owner_email?: string | null, reasons: string[], can_merge: boolean,
 *   merge_blocked?: string | null }} IdentityMatch
 */

/** @param {{ match: IdentityMatch, fills: boolean, busy: boolean, blocked: boolean, onMerge: () => void }} props */
function MergeControl({ match, fills, busy, blocked, onMerge }) {
  const t = useTranslations("admin.producers.identity_matches");
  const tCommon = useTranslations("admin.common");
  const [confirming, setConfirming] = useState(false);
  if (!match.can_merge) {
    return match.merge_blocked ? <p className="text-xs text-muted">{match.merge_blocked}</p> : null;
  }
  if (!confirming) {
    return (
      <Button variant="outlined" size="sm" onClick={() => setConfirming(true)}>
        {t("merge")}
      </Button>
    );
  }
  const values = { other: match.name, email: match.owner_email || "" };
  return (
    <Box tone="white" role="group" aria-label={t("merge")} className="flex flex-col gap-2 p-2 text-xs">
      <p>{fills ? t("confirm_fill", values) : t("confirm_remove_only", values)}</p>
      {blocked && <InlineMessage tone="info" size="sm">{t("unsaved")}</InlineMessage>}
      <ActionRow>
        <Button variant="dangerOutlined" size="sm" loading={busy} disabled={busy || blocked} onClick={onMerge}>
          {t("confirm_yes")}
        </Button>
        <Button variant="outlined" size="sm" disabled={busy} onClick={() => setConfirming(false)}>
          {tCommon("cancel")}
        </Button>
      </ActionRow>
    </Box>
  );
}

/** @param {{ producerId: string }} args */
function useMatches({ producerId }) {
  const t = useTranslations("admin.producers.identity_matches");
  const [state, setState] = useState(/** @type {{ phase: string, matches: IdentityMatch[] }} */ ({ phase: "idle", matches: [] }));
  const load = () => {
    setState({ phase: "loading", matches: [] });
    api
      .get(`/admin/producers/${producerId}/identity-matches`)
      .then((r) => {
        const parsed = IdentityMatchesSchema.safeParse(r.data);
        if (parsed.success) setState({ phase: "ready", matches: /** @type {IdentityMatch[]} */ (parsed.data.matches) });
        else setState({ phase: "error", matches: [] });
      })
      .catch(() => setState({ phase: "error", matches: [] }));
  };
  const [busyId, setBusyId] = useState(/** @type {string | null} */ (null));
  /** @param {{ otherId: string, onMerged: () => void }} req */
  const merge = ({ otherId, onMerged }) => {
    setBusyId(otherId);
    api
      .post(`/admin/producers/${producerId}/merge-owned`, { other_producer_id: otherId }, { timeout: MERGE_TIMEOUT_MS })
      .then((r) => {
        // Rule 19: an unexpected body is reported; the page reloads anyway.
        if (OwnedMergeSchema.safeParse(r.data).success) showToast.success(t("done"));
        else showToast.error(t("error"));
        // The merged page is gone: read the list again, then the page.
        load();
        onMerged();
      })
      .catch((error) => showToast.error(detailToMessage(error?.response?.data?.detail) || t("error")))
      .finally(() => setBusyId(null));
  };
  return { state, load, busyId, merge };
}

/**
 * @param {{ producerId: string, status: string, blocked?: boolean, onMerged: () => void }} props
 *   blocked: the page holds unsaved edits; a merge reloads it and would drop them.
 */
export default function AdminIdentityMatchesPanel({ producerId, status, blocked = false, onMerged }) {
  const t = useTranslations("admin.producers.identity_matches");
  const { state, load, busyId, merge } = useMatches({ producerId });
  const fills = FILL_STATUSES.includes(status);
  return (
    <Card as="section" padding="wide" data-testid="identity-matches-panel" className="mb-6 max-w-4xl">
      <Heading level={2} size={3} variant="sans" className="mb-2 text-primary">{t("title")}</Heading>
      <p className="text-sm text-muted mb-4">{t("intro")}</p>
      {state.phase === "idle" && (
        <Button variant="secondary" size="sm" onClick={load}>{t("check")}</Button>
      )}
      {state.phase === "loading" && <SkeletonRows count={2} lines={2} label={t("loading")} />}
      {state.phase === "error" && <AdminLoadError testId="identity-matches-load-error" message={t("load_error")} onRetry={load} />}
      {state.phase === "ready" && state.matches.length === 0 && (
        <p className="text-sm" data-testid="identity-matches-empty">{t("empty")}</p>
      )}
      {state.phase === "ready" && state.matches.length > 0 && (
        <ul className="space-y-3" data-testid="identity-matches-list">
          {state.matches.map((m) => (
            <li key={m.producer_id} className="flex flex-col items-start gap-1">
              <AdminMatchLine match={{ ...m, id: m.producer_id }} />
              <MergeControl
                match={m}
                fills={fills}
                busy={busyId === m.producer_id}
                blocked={blocked}
                onMerge={() => merge({ otherId: m.producer_id, onMerged })}
              />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
