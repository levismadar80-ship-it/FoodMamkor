// @ts-check
"use client";

/**
 * Module:   OwnerAssistantPhotoCard
 * Purpose:  The card a product photo opens in the dashboard assistant
 *           (MEH-4013): each photo with the suggested name and description to
 *           edit and an empty price she must fill, then «הוספה».
 * Touches:  POST /producers/me/products, one per row (the owner's own add
 *           route: the same validation, cap, moderation and photo ownership
 *           check as the product form).
 * Does NOT: upload or read the photo (lib/owner-photos.js did), or guess a
 *           price or allergens (allergens stay in the product form).
 * Related:  components/MenuReviewRow.jsx (the fields, reused as is) ·
 *           components/MenuImport.jsx (the menu version of the same review)
 * History:  MEH-4013 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import Button from "@/components/ui/Button";
import ProductThumb from "@/components/ui/ProductThumb";
import InlineMessage from "@/components/ui/InlineMessage";
import MenuReviewRow, { rowProblem } from "@/components/MenuReviewRow";

const THUMB_PX = 80;

/**
 * @typedef {import("@/components/MenuReviewRow").MenuDraftRow & { image_url: string }} PhotoDraft
 * @param {import("@/lib/owner-photos").PhotoRow} row
 * @returns {PhotoDraft}
 */
function photoDraft(row) {
  return { ...row, price_min: "", price_max: "", price_unit: "unit", uncertain: [] };
}

/** @param {PhotoDraft} r */
function photoPayload(r) {
  return {
    name: r.name.trim(),
    description: r.description.trim() || null,
    price_min: Number(r.price_min),
    price_max: r.price_max.trim() ? Number(r.price_max) : null,
    price_unit: r.price_unit,
    image_url: r.image_url,
  };
}

/**
 * @param {{ rows: import("@/lib/owner-photos").PhotoRow[], onAdded: () => void }} props
 */
export default function OwnerAssistantPhotoCard({ rows: initial, onAdded }) {
  const t = useTranslations("owner_assistant.photo");
  const tp = useTranslations("settings.products");
  const [rows, setRows] = useState(() => initial.map(photoDraft));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const add = async () => {
    setError("");
    setSaving(true);
    // One at a time: a row the server refuses stays on the card with the
    // reason; the rows already added leave it.
    let left = rows;
    for (const row of rows) {
      try {
        await api.post("/producers/me/products", photoPayload(row));
        left = left.filter((x) => x.key !== row.key);
      } catch (err) {
        setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tp("errors.save_failed"));
        break;
      }
    }
    setRows(left);
    setSaving(false);
    if (left.length === 0) onAdded();
  };

  const blocked = rows.length === 0 || rows.some((r) => rowProblem(r) !== null);
  return (
    <section data-testid="owner-photo-card" className="space-y-3">
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.key} className="space-y-2" data-testid="owner-photo-row">
            <ProductThumb src={r.image_url} name={r.name || t("alt")} px={THUMB_PX}
              className="w-20 h-20 rounded-md border border-border" />
            <ul>
              <MenuReviewRow row={r}
                onChange={(key, patch) => setRows((rs) => rs.map((x) => (x.key === key ? { ...x, ...patch } : x)))}
                onRemove={(key) => setRows((rs) => rs.filter((x) => x.key !== key))} />
            </ul>
          </li>
        ))}
      </ul>
      {error && <InlineMessage size="sm">{error}</InlineMessage>}
      <Button type="button" onClick={add} loading={saving} disabled={blocked || saving} data-testid="owner-photo-add">
        {tp("organize.group_add_cta")}
      </Button>
    </section>
  );
}
