// @ts-check
"use client";

/**
 * Module:   OutreachDemoRequest
 * Purpose:  On /admin/outreach, the pieces of the "sample page on request"
 *           flow: the «ביקשו עמוד» badge on a lead the business sent itself,
 *           and, on an open lead, the draft page that matches it with one
 *           button that opens WhatsApp holding the approved message and a
 *           fresh /v/ link.
 * Touches:  POST /admin/producers/{id}/preview-link (mints the /v/ link) ·
 *           the caller's onSent (PATCH /admin/outreach/{id} → contacted).
 * Does NOT: send anything — WhatsApp opens with the text filled in and the
 *           admin presses send. Does not find the draft: the list route
 *           returns `matching_draft` (admin_outreach.py _with_matching_pages).
 * Related:  components/admin/DraftPreviewLinkPanel.jsx (same mint route) ·
 *           backend/app/routers/business_suggestions.py _submit_own_business.
 */

import { useState } from "react";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { getWhatsAppHref, normalizePhone } from "@/lib/utils";
import Button from "@/components/ui/Button";
import Link from "@/components/ui/Link";
import { OUTREACH_OPEN_STATUSES } from "@/lib/server-lists";

export const SELF_REQUEST_SOURCE = "self_request";

const URL_LINE = /^https?:\/\/\S+$/;
// A line of its own that a finger has to hit: 44 px on a phone, 32 on a computer.
const TAP_ROW = "inline-flex items-center min-h-touch md:min-h-8";

/**
 * The lead's notes, one line each; a line that is a whole http(s) URL is a
 * link, so the extra links a business sent open in one click (for the
 * extension). Anything else is plain text (React escapes it).
 *
 * @param {{ notes: string, leadId: string }} props
 */
function NoteLines({ notes, leadId }) {
  return (
    <ul className="mt-1 text-xs text-muted font-normal" data-testid={`self-request-notes-${leadId}`}>
      {notes.split("\n").map((line, i) => (
        <li key={i} className="[overflow-wrap:anywhere]">
          {URL_LINE.test(line) ? (
            <Link href={line} target="_blank" rel="noopener noreferrer" dir="ltr" className={TAP_ROW}>
              {line}
            </Link>
          ) : (
            line
          )}
        </li>
      ))}
    </ul>
  );
}

/** @param {{ lead: { id: string, source?: string, website?: string | null, notes?: string | null }, t: Function }} props */
export function SelfRequestBadge({ lead, t }) {
  if (lead.source !== SELF_REQUEST_SOURCE) return null;
  return (
    <>
      <span
        className="ms-2 align-middle inline-block text-compact px-2 py-0.5 rounded-full bg-green-50 text-primary border border-border"
        data-testid={`self-request-badge-${lead.id}`}
      >
        {t("outreach.demo.badge")}
      </span>
      {lead.website && (
        <p className="mt-1 text-xs font-normal">
          <Link href={lead.website} target="_blank" rel="noopener noreferrer" dir="ltr" className={TAP_ROW}>
            {lead.website}
          </Link>
        </p>
      )}
      {lead.notes && <NoteLines notes={lead.notes} leadId={lead.id} />}
    </>
  );
}

/**
 * Open WhatsApp with the message and a fresh /v/ link. The tab is opened
 * inside the click, before the await: Safari blocks a window.open that comes
 * after one.
 *
 * @param {{ phone: string, draftId: string, t: Function }} args
 * @returns {Promise<boolean>}
 */
async function openWhatsAppWithLink({ phone, draftId, t }) {
  const win = window.open("", "_blank");
  // A blocked tab: mint nothing and stay on the list (navigating this page
  // away would cancel the PATCH to «contacted»).
  if (!win) {
    showToast.error(t("outreach.toasts.prefill_failed"));
    return false;
  }
  win.opener = null;
  try {
    const r = await api.post(`/admin/producers/${draftId}/preview-link`);
    const text = t("outreach.demo.wa_message", { link: r.data.url });
    win.location.href = getWhatsAppHref(phone, text);
    return true;
  } catch {
    win.close();
    showToast.error(t("outreach.toasts.prefill_failed"));
    return false;
  }
}

/**
 * @param {{
 *   lead: { id: string, source?: string, status: string, phone?: string | null,
 *           matching_draft?: { id: string, name: string, sendable?: boolean } | null },
 *   t: Function,
 *   onSent: (leadId: string) => void,
 * }} props
 */
export function DemoDraftCell({ lead, t, onSent }) {
  const [pending, setPending] = useState(false);
  if (!OUTREACH_OPEN_STATUSES.includes(lead.status)) return null;
  const draft = lead.matching_draft;
  if (!draft) {
    if (lead.source !== SELF_REQUEST_SOURCE) return null;
    return (
      <p className="mt-1 text-xs text-muted font-normal" data-testid={`no-draft-${lead.id}`}>
        {t("outreach.demo.no_draft")}
      </p>
    );
  }
  // Only an ownerless draft can get a /v/ link, and only a mobile number
  // makes a wa.me chat (normalizePhone returns "" for anything else).
  const phone = normalizePhone(lead.phone || "");
  const canSend = Boolean(draft.sendable && phone);
  const send = async () => {
    setPending(true);
    const opened = await openWhatsAppWithLink({ phone, draftId: draft.id, t });
    setPending(false);
    if (opened && lead.status === "new") onSent(lead.id);
  };
  return (
    <div className="mt-1 text-xs font-normal flex flex-wrap items-center gap-2" data-testid={`matching-draft-${lead.id}`}>
      <span className="text-muted">{t("outreach.demo.matching")}:</span>
      <Link href={`/admin/producers/${draft.id}/edit`} className={`${TAP_ROW} min-w-touch md:min-w-0`}>{draft.name}</Link>
      {canSend && (
        <Button size="sm" variant="outlined" onClick={send} loading={pending} data-testid={`send-demo-${lead.id}`}>
          {t("outreach.demo.send")}
        </Button>
      )}
    </div>
  );
}
