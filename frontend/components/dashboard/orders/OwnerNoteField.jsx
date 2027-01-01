// @ts-check
"use client";

/**
 * Module:   OwnerNoteField
 * Purpose:  A business's private note (MEH-4038), closed by default: a small
 *           «הוספת …» button when there is no note, the note on one line with
 *           «עריכה» when there is, and a field with «שמירה» / «ביטול» when open.
 *           One component for the order card and the customer row.
 * Touches:  nothing directly — the caller's `onSave` writes
 *           (lib/owner-notes.js) and resolves to the note as saved.
 * Does NOT: decide who may write (the server does: staff on an order, the
 *           owner only on a customer). Does NOT show anything to a buyer.
 * Related:  components/dashboard/orders/OrderCard.jsx,
 *           components/dashboard/orders/OrderCustomersCard.jsx
 * History:  MEH-4038 (creation, 30/11/2026); MEH-4518 (the order card's
 *           footer can open it: `open` + `onOpenChange` given → controlled,
 *           and no «הוספת …» button of its own when there is no note)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import ActionRow from "@/components/ui/ActionRow";
import Textarea from "@/components/ui/Textarea";
import { showErrorToast } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import SHARED from "@/lib/server-constants.json";

// The server's cap (backend OWNER_NOTE_MAX, schemas/product_order_notes.py), via lib/server-constants.json.
const OWNER_NOTE_MAX = SHARED.order_owner_note_max;

/**
 * @typedef {{
 *   kind: "order" | "customer",
 *   note: string | null,
 *   onSave: (text: string, opened: string | null) => Promise<string | null>,
 *   open?: boolean,
 *   onOpenChange?: (open: boolean) => void,
 * }} Props
 */

/** @param {{ kind: "order" | "customer", note: string | null, onOpen: () => void }} props */
function ClosedNote({ kind, note, onOpen }) {
  const t = useTranslations("dashboard.producer.orders.owner_note");
  // «עריכה» / «ביטול» / «שמירה»: existing keys, not copies (messages-hygiene-guard).
  const tCommon = useTranslations("admin.common");
  if (!note) {
    return (
      <Button variant="text" size="sm" onClick={onOpen} data-testid="owner-note-add">
        {t(`${kind}_add`)}
      </Button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 min-w-0 text-sm" data-testid="owner-note-shown">
      <span className="shrink-0 font-medium text-text">{t(`${kind}_title`)}</span>
      <span className="min-w-0 max-w-max grow basis-16 truncate own-direction text-fg-muted" data-testid="owner-note-text">{note}</span>
      <Button variant="text" size="sm" onClick={onOpen} data-testid="owner-note-edit">
        {tCommon("edit")}
      </Button>
    </div>
  );
}

/** @param {Props} props */
export default function OwnerNoteField({ kind, note, onSave, open: openProp, onOpenChange }) {
  const t = useTranslations("dashboard.producer.orders.owner_note");
  const tError = useTranslations("error");
  const tCommon = useTranslations("admin.common");
  const tOrders = useTranslations("dashboard.producer.orders.settings");
  const controlled = openProp !== undefined;
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlled ? openProp : ownOpen;
  const setOpen = (/** @type {boolean} */ next) => (controlled ? onOpenChange?.(next) : setOwnOpen(next));
  const [draft, setDraft] = useState(note ?? "");
  // What the box was opened with: the list refreshes under it, and a colleague
  // may save a note meanwhile.
  const [opened, setOpened] = useState(note);
  const [saving, setSaving] = useState(false);
  // Opened from outside (the card's footer): start from the saved note, as
  // `start` does (adjusting state on a prop change, react.dev «You Might Not
  // Need an Effect»).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setDraft(note ?? "");
      setOpened(note);
    }
  }

  const start = () => {
    setDraft(note ?? "");
    setOpened(note);
    setOpen(true);
  };
  const save = async () => {
    setSaving(true);
    try {
      await onSave(draft, opened);
      setOpen(false);
      showToast.success(t("saved"));
    } catch (err) {
      showErrorToast(err, tError);
    } finally {
      setSaving(false);
    }
  };

  if (!open) return controlled && !note ? null : <ClosedNote kind={kind} note={note} onOpen={start} />;
  return (
    <div className="space-y-2" data-testid="owner-note-open">
      <Textarea
        label={t(`${kind}_label`)}
        value={draft}
        onChange={(/** @type {any} */ e) => setDraft(e.target.value)}
        maxLength={OWNER_NOTE_MAX}
        placeholder={t("placeholder")}
        className="resize-y"
        data-testid="owner-note-input"
      />
      <ActionRow>
        <Button size="sm" onClick={save} loading={saving} data-testid="owner-note-save">
          {tOrders("save")}
        </Button>
        <Button variant="outlined" size="sm" onClick={() => setOpen(false)} disabled={saving} data-testid="owner-note-cancel">
          {tCommon("cancel")}
        </Button>
      </ActionRow>
    </div>
  );
}
