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
import { createOnce } from "@/lib/create-once";
import { detailToMessage } from "@/lib/errors";
import { announceOwnerPageUpdated } from "@/lib/owner-page-updated";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import ProductThumb from "@/components/ui/ProductThumb";
import InlineMessage from "@/components/ui/InlineMessage";
import MenuReviewRow, { rowProblem } from "@/components/MenuReviewRow";

const THUMB_PX = 80;

/** @param {import("@/lib/owner-photos").PhotoRow} r */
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
 * The rows live in the chat message (`rows` / `onRows`), so closing and
 * reopening the panel keeps what she typed and never offers a row that was
 * already added. `added`: how many from this card are on her page already.
 * @param {{ rows: import("@/lib/owner-photos").PhotoRow[], added: number,
 *   onRows: (rows: import("@/lib/owner-photos").PhotoRow[], addedNow: number) => void,
 *   onAdded: () => void }} props
 */
export default function OwnerAssistantPhotoCard({ rows, added, onRows, onAdded }) {
  const t = useTranslations("owner_assistant.photo");
  const tp = useTranslations("settings.products");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // Every change goes back to the message. A card emptied by «הסרה» after
  // something was added is finished; one emptied before is simply gone.
  const update = (/** @type {import("@/lib/owner-photos").PhotoRow[]} */ next, addedNow = 0) => {
    onRows(next, addedNow);
    if (next.length === 0 && added + addedNow > 0) onAdded();
    else if (addedNow > 0) announceOwnerPageUpdated();
  };

  const add = async () => {
    setError("");
    setSaving(true);
    // One at a time: a row the server refuses stays on the card with the
    // reason; the rows already added leave it.
    let left = rows;
    for (const row of rows) {
      try {
        const body = photoPayload(row);
        await createOnce("product", body, (once) => api.post("/producers/me/products", body, once));
        left = left.filter((x) => x.key !== row.key);
      } catch (err) {
        setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tp("errors.save_failed"));
        break;
      }
    }
    setSaving(false);
    update(left, rows.length - left.length);
  };

  const blocked = rows.length === 0 || rows.some((r) => rowProblem(r) !== null);
  return (
    <section data-testid="owner-photo-card" className="space-y-3">
      <fieldset disabled={saving} className="space-y-3">
        {rows.map((r) => (
          <div key={r.key} className="space-y-2" data-testid="owner-photo-row">
            <ProductThumb src={r.image_url} name={r.name || t("alt")} px={THUMB_PX}
              className={`${surfaceLook("line", "row")} w-20 h-20`} />
            <ul>
              <MenuReviewRow row={r}
                onChange={(key, patch) => update(rows.map((x) => (x.key === key ? { ...x, ...patch } : x)))}
                onRemove={(key) => update(rows.filter((x) => x.key !== key))} />
            </ul>
          </div>
        ))}
      </fieldset>
      {error && <InlineMessage size="sm">{error}</InlineMessage>}
      <Button type="button" onClick={add} loading={saving} disabled={blocked || saving} data-testid="owner-photo-add">
        {tp("organize.group_add_cta")}
      </Button>
    </section>
  );
}
