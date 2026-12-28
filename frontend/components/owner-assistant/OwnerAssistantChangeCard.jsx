// @ts-check
"use client";

/**
 * Module:   OwnerAssistantChangeCard
 * Purpose:  The button under a change the assistant prepared on her page (a
 *           price, hours, a text, an answer to a review, an order): «אישור
 *           השינוי» applies it, «ביטול» drops it. Nothing is saved before
 *           she presses (MEH-2109).
 * Touches:  POST /chat/owner/confirm (the same owner tool, confirm=true, with
 *           the preview's token; the server re-checks everything).
 * Does NOT: word the change (the assistant's answer above it does; the card
 *           lists the values themselves) or hold the conversation
 *           (OwnerAssistantPanel.jsx).
 * Related:  backend/app/services/owner_assistant_tools.py · OwnerAssistantCard.jsx
 * History:  MEH-2109 (20/12/2026): the assistant gets the owner MCP tools;
 *           MEH-4900 the values that will be saved.
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import ActionRow from "@/components/ui/ActionRow";
import { changeRows } from "@/lib/assistant-change-rows";
import { OwnerChatConfirmChatOwnerConfirmPostResponse as ConfirmOut } from "@/lib/generated/api.zod";

/**
 * @param {{ change: { tool: string, arguments: Record<string, any>, confirm_token: string },
 *   onDone: (result: { ok: boolean, line: string }) => void }} props
 */
export default function OwnerAssistantChangeCard({ change, onDone }) {
  const t = useTranslations("owner_assistant.change");
  const tAssistant = useTranslations("owner_assistant");
  // The drop label reuses the dashboard's one «ביטול» (messages-hygiene).
  const tCancel = useTranslations("page_fill");
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const apply = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.post("/chat/owner/confirm", { ...change, locale: locale === "en" ? "en" : "he" });
      const parsed = ConfirmOut.safeParse(res.data);
      if (!parsed.success) throw new Error("shape");
      onDone({ ok: parsed.data.ok, line: parsed.data.reply });
    } catch (e) {
      // Nothing was saved and the preview is still good: keep the card so she
      // can press again (a refused change comes back as an answer, above).
      const status = /** @type {any} */ (e)?.response?.status;
      setError(status === 429 ? tAssistant("error_rate_limit") : tAssistant("error_generic"));
    } finally {
      setBusy(false);
    }
  };

  // What kind of change this is comes from the tool the server prepared, not
  // from the assistant's words: text read from an order or a review can steer
  // the model's description, but not this line (security review, MEH-2109).
  const kind = /^[a-z_]+$/.test(change.tool) && t.has(`tools.${change.tool}`) ? t(`tools.${change.tool}`) : t("tools.other");

  // The values themselves, for the same reason: this is what the button sends.
  /** @param {string} key */
  const known = (key) => t.has(`fields.${key}`);
  const { rows, more } = changeRows(change.arguments, known);

  return (
    <div className="rounded-md border border-border bg-surface p-3" data-testid="owner-assistant-change">
      <p className="mb-2 text-sm font-semibold text-fg" data-testid="owner-assistant-change-kind">{kind}</p>
      {rows.length > 0 && (
        <ul className="mb-3 max-h-48 space-y-1 overflow-y-auto text-sm text-fg" data-testid="owner-assistant-change-values">
          {rows.map((row, i) => (
            <li key={i} className="whitespace-pre-line break-words">
              {row.cleared && t("cleared", { field: t(`fields.${row.key}`) })}
              {!row.cleared && known(row.key) && <span className="text-fg-muted">{t(`fields.${row.key}`)}: </span>}
              {!row.cleared && <bdi>{row.value}</bdi>}
            </li>
          ))}
        </ul>
      )}
      {more && <p className="mb-3 text-xs text-fg-muted" data-testid="owner-assistant-change-more">{t("more")}</p>}
      <ActionRow>
        <Button size="sm" onClick={apply} loading={busy} data-testid="owner-assistant-change-apply">
          {t("apply")}
        </Button>
        <Button size="sm" variant="outlined" disabled={busy}
          onClick={() => onDone({ ok: false, line: t("dropped") })} data-testid="owner-assistant-change-drop">
          {tCancel("cancel")}
        </Button>
      </ActionRow>
      {error && <InlineMessage size="xs" className="mt-2" data-testid="owner-assistant-change-error">{error}</InlineMessage>}
    </div>
  );
}
