// @ts-check
"use client";
/**
 * Module:   ProductOptionGroupsField
 * Purpose:  «תוספות לבחירה במנה» in the owner's product editor (MEH-4572):
 *           the business's add-on groups as checkboxes, saved on their own
 *           button. The ticked groups show on the dish in the library's
 *           order.
 * Touches:  lib/option-groups.js (loadGroups, setDishGroups).
 * Does NOT: create or edit a group: that is «הגדרת תוספות למנות» under the
 *           product list (OptionGroupsPanel). Does NOT render on the add
 *           form: a dish needs an id first, as with its sizes.
 * Related:  components/dashboard/ProductVariantsField.jsx (the same «saved on
 *           its own button» block, beside it), components/ProductsSection.jsx
 * History:  MEH-4572 (creation)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import { SkeletonBlock } from "@/components/Skeleton";
import { detailToMessage } from "@/lib/errors";
import { MAX_GROUPS_PER_DISH, loadGroups, setDishGroups } from "@/lib/option-groups";
import { showToast } from "@/lib/toast";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { toggleInSet } from "@/lib/toggle-in-set";
import { uiNames } from "@/components/ui/UiNames";

/** @typedef {import("@/lib/option-groups").Group} Group */

/**
 * The ticked ids in the library's order, so the dish shows its groups in
 * the order the owner keeps them in.
 * @param {Group[]} library @param {Set<string>} ticked
 */
export function orderedIds(library, ticked) {
  return library.filter((g) => ticked.has(g.id)).map((g) => g.id);
}

/**
 * @param {{ productId: string, linked?: { id: string }[], onSaved: (groups: any[]) => void }} props
 */
export default function ProductOptionGroupsField({ productId, linked = [], onSaved }) {
  const t = useTranslations("option_groups");
  const [attempt, setAttempt] = useState(0);
  const { data: library, error: loadError } = useKeyedRead(`option-groups:${productId}:${attempt}`, loadGroups);
  const [ticked, setTicked] = useState(() => new Set(linked.map((g) => g.id)));
  const [opened, setOpened] = useState(() => linked.map((g) => g.id)); // MEH-3625
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  /** @param {string} id */
  const toggle = (id) => setTicked((s) => toggleInSet(s, id));

  const save = async () => {
    if (ticked.size > MAX_GROUPS_PER_DISH) {
      setError(t("dish_cap", { max: MAX_GROUPS_PER_DISH }));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const saved = await setDishGroups(productId, orderedIds(library ?? [], ticked), opened);
      // Another window's groups may have been kept: show what is stored.
      const ids = saved.map((g) => g.id);
      setOpened(ids);
      setTicked(new Set(ids));
      onSaved(saved);
      showToast.success(t("dish_saved"));
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("save_failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <fieldset className="space-y-2" data-testid="product-option-groups-field">
      <legend className="text-sm font-medium text-text">{t("dish_legend")}</legend>
      {loadError ? <ListLoadError inline message={t("load_failed")} onRetry={() => setAttempt((n) => n + 1)} testId="product-option-groups-load-error" /> : null}
      {!library && !loadError && <SkeletonBlock watch className="block h-10 w-full" data-testid="product-option-groups-loading" />}
      {library && library.length === 0 && <p className="text-xs text-fg-muted" data-testid="product-option-groups-none">{uiNames(t("dish_none"))}</p>}
      {library && library.length > 0 && (
        <>
          <p className="text-xs text-fg-muted">{t("dish_hint")}</p>
          {library.map((g) => (
            <Checkbox key={g.id} className="flex items-center gap-2 text-sm text-text" checked={ticked.has(g.id)}
              onChange={() => toggle(g.id)} data-testid="product-option-group">
              {g.name}
            </Checkbox>
          ))}
          <Button type="button" size="sm" onClick={save} busy={saving} data-testid="product-option-groups-save">{t("dish_save")}</Button>
        </>
      )}
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
    </fieldset>
  );
}
