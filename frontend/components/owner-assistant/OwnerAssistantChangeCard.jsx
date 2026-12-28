// @ts-check
"use client";

/**
 * Module:   OwnerAssistantChangeCard
 * Purpose:  The button under a change the assistant prepared on her page (a
 *           price, hours, a text, an answer to a review, an order): «אישור
 *           השינוי» applies it, «לא עכשיו» drops it. Nothing is saved before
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
import { languageOf } from "@/i18n/languages";

/** @typedef {Record<string, any>} ToolArgs */

/** @param {ToolArgs} args */
function faqMark(args) {
  if (!args.faq_id) return "new";
  return "question" in args || "answer" in args ? "edit" : "still_right";
}

/** @param {ToolArgs} args */
function arrangeMark(args) {
  if (args.section_id) return "section";
  return args.to_top === true ? "top" : "none";
}

/**
 * is_active=false cancels it and tells everyone who signed up.
 * @param {ToolArgs} args
 */
const cancelMark = (args) => (args.is_active === false ? "cancel" : undefined);

/** @type {Record<string, (args: ToolArgs) => string | undefined>} */
const MARKS = {
  save_faq: faqMark,
  set_page_video: (args) => (args.remove === true ? "remove" : undefined),
  save_location: (args) => (args.location_id ? undefined : args.kind),
  save_sections: (args) => (args.remove?.length ? "remove" : undefined),
  arrange_products: arrangeMark,
  set_group_buy_status: (args) => args.status,
  set_availability: (args) => args.state,
  update_event: cancelMark,
  update_workshop: cancelMark,
};

/**
 * Which of the tool's marks this change is, from what the server will save.
 * @param {{ tool: string, arguments: ToolArgs }} change
 */
function markOf({ tool, arguments: args }) {
  const mark = MARKS[tool] ?? ((/** @type {ToolArgs} */ rest) => rest.action ?? rest.choice);
  return mark(args ?? {});
}

/**
 * @param {{ change: { tool: string, arguments: Record<string, any>, confirm_token: string },
 *   onDone: (result: { ok: boolean, line: string }) => void }} props
 */
export default function OwnerAssistantChangeCard({ change, onDone }) {
  const t = useTranslations("owner_assistant.change");
  const tAssistant = useTranslations("owner_assistant");
  // «לא עכשיו», not «ביטול»: under «ביטול הזמנה של לקוח» a «ביטול» button reads
  // as doing the cancel. The site's one «לא עכשיו» (messages-hygiene).
  const tLater = useTranslations("reviews");
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const apply = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.post("/chat/owner/confirm", { ...change, locale: languageOf(locale).closest });
      const parsed = ConfirmOut.safeParse(res.data);
      if (!parsed.success) throw new Error("shape");
      onDone({ ok: parsed.data.ok, line: parsed.data.reply });
    } catch (e) {
      // No answer, so she keeps the card and can press again (a refused change
      // comes back as an answer, above). Not «the message was not sent»: under
      // a cancelled order that reads as the customer's message.
      const status = /** @type {any} */ (e)?.response?.status;
      setError(status === 429 ? tAssistant("error_rate_limit") : t("failed"));
    } finally {
      setBusy(false);
    }
  };

  // What kind of change this is comes from the tool the server prepared, not
  // from the assistant's words: text read from an order or a review can steer
  // the model's description, but not this line (security review, MEH-2109).
  // A tool that does several things (update_order_status, save_faq) names the
  // exact one, so «cancel» never sits under a general line.
  const names = [`${change.tool}_${markOf(change)}`, change.tool, "other"];
  const kind = t(`tools.${names.find((name) => /^[a-z_]+$/.test(name) && t.has(`tools.${name}`))}`);

  // The values themselves, for the same reason: this is what the button sends.
  /** @param {string} key */
  const known = (key) => t.has(`fields.${key}`);
  const { rows, more } = changeRows(change.arguments, known);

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
        <Button size="sm" onClick={apply} busy={busy} data-testid="owner-assistant-change-apply">
          {t("apply")}
        </Button>
        <Button size="sm" variant="outlined" busy={busy}
          onClick={() => onDone({ ok: false, line: t("dropped") })} data-testid="owner-assistant-change-drop">
          {tLater("invite_later")}
        </Button>
      </ActionRow>
      {error && <InlineMessage size="xs" className="mt-2" data-testid="owner-assistant-change-error">{error}</InlineMessage>}
    </div>
  );
}
