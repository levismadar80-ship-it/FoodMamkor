// @ts-check
"use client";

/**
 * Module:   AdminProductRenameButton
 * Purpose:  «שינוי שם» on one product row of DraftProductsPanel: the admin
 *           renames a product on a page with no owner yet (draft or live)
 *           without deleting it, so its photo, price and order stay.
 * Touches:  PATCH /admin/producers/{id}/products/{product_id}
 *           (producer_claim.py admin_rename_product). 409 once the page has
 *           an owner; that detail is shown verbatim.
 * Does NOT: change the description, price or diet flags (the add form, the
 *           price route and the owner's dashboard do), or render on a page
 *           with an owner (page.js gates the whole panel).
 * History:  MEH-4286 (creation, Sapir 04/12/2026 — Ein Harod «שמן זית»).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { DraftProductSchema } from "@/lib/api-responses-admin";
import Input from "@/components/ui/Input";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import SHARED from "@/lib/server-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";

/**
 * @param {{ producerId: string, productId: string, name: string, onRenamed: (name: string) => void }} props
 */
export default function AdminProductRenameButton({ producerId, productId, name, onRenamed }) {
  const t = useTranslations("admin.producers.draft_products");
  const tErr = useTranslations("settings.products.errors");
  const tForm = useTranslations("settings.products.form");
  const tCommon = useTranslations("admin.common");
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(name);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    const next = value.trim();
    if (!next) {
      setError(tErr("name_required"));
      document.getElementById(`draft-product-rename-${productId}`)?.focus();
      return;
    }
    setSaving(true);
    setError("");
    try {
      const r = await api.patch(`/admin/producers/${producerId}/products/${productId}`, { name: next });
      // Rule 19. A 200 that fails the schema still saved: show the name asked for.
      const parsed = DraftProductSchema.safeParse(r.data);
      onRenamed(parsed.success ? parsed.data.name : next);
      showToast.success(tCommon("saved_check"));
      setOpen(false);
    } catch (err) {
      setError(detailToMessage(err?.response?.data?.detail) || tErr("save_failed"));
    } finally {
      setSaving(false);
    }
  };

  if (!open) {
    return (
      <Button
        type="button"
        variant="outlined"
        size="sm"
        data-testid="draft-product-rename"
        aria-label={t("rename_aria", { name })}
        onClick={() => {
          setValue(name);
          setError("");
          setOpen(true);
        }}
      >
        {t("rename")}
      </Button>
    );
  }

  return (
    <form onSubmit={save} noValidate className="w-full flex flex-col gap-2" data-testid="draft-product-rename-form">
      <Input
        id={`draft-product-rename-${productId}`}
        {...serverTextLimit(SHARED.product_name_max)}
        label={tForm("name_label")}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        required
      />
      {error && <InlineMessage data-testid="draft-product-rename-error">{error}</InlineMessage>}
      <ActionRow>
        <Button type="submit" variant="primary" size="sm" busy={saving} data-testid="draft-product-rename-save">
          {tCommon("save")}
        </Button>
        <Button type="button" variant="outlined" size="sm" disabled={saving} onClick={() => setOpen(false)}>
          {tCommon("cancel")}
        </Button>
      </ActionRow>
    </form>
  );
}
