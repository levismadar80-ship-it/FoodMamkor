// @ts-check
"use client";
/**
 * Module:   OptionGroupsPanel
 * Purpose:  «הגדרת תוספות למנות» under the owner's product list (MEH-4572):
 *           closed by default; open, it lists the business's add-on groups
 *           (rule, dish count, each add-on with an «במלאי» switch that
 *           reaches every dish at once) and opens the editor for a new group,
 *           an example group, or an existing one.
 * Touches:  lib/option-groups.js (loadGroups, setOptionStock).
 * Does NOT: edit a group (OptionGroupEditor), or pick a dish's groups from
 *           the dish (ProductOptionGroupsField).
 * Related:  components/ProductOrganizer.jsx (same closed-link pattern and
 *           place), components/ProductsSection.jsx (the host)
 * History:  MEH-4572 (creation); MEH-4606 (add-ons in an even grid, the two
 *           actions one width through ui/ActionRow)
 */

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "@phosphor-icons/react";

import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import Pressable from "@/components/ui/Pressable";
import Switch from "@/components/ui/Switch";
import { SkeletonBlock } from "@/components/Skeleton";
import OptionGroupEditor from "@/components/dashboard/options/OptionGroupEditor";
import { MAX_GROUPS, blankDraft, blankRow, draftFrom, loadGroups, ruleOf, setOptionStock } from "@/lib/option-groups";
import { showToast } from "@/lib/toast";

/** @typedef {import("@/lib/option-groups").Group} Group */
/** @typedef {import("@/lib/option-groups").Draft} Draft */
/** @typedef {{ id: string, name: string, variants?: { name: string }[], option_groups?: Group[] }} Product */

/**
 * The dishes after a group was saved (or deleted, `saved` null): each dish
 * holds the group exactly when the group lists it, so the dish editor opens
 * with the same ticks the server has.
 * @param {Product[]} products @param {string} groupId @param {Group | null} saved
 */
export function relinked(products, groupId, saved) {
  return products.map((p) => {
    const rest = (p.option_groups ?? []).filter((g) => g.id !== groupId);
    const keep = saved && (saved.product_ids ?? []).includes(p.id);
    const at = (p.option_groups ?? []).findIndex((g) => g.id === groupId);
    if (!keep) return { ...p, option_groups: rest };
    const next = [...rest];
    next.splice(at < 0 ? next.length : at, 0, saved);
    return { ...p, option_groups: next };
  });
}

const LINK = "inline-flex items-center min-h-touch text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current";
/** The examples offered when there is no group yet, with their rule. */
const TEMPLATES = /** @type {const} */ ([
  ["extras", "any"], ["sauces", "any"], ["bread", "one_required"], ["remove", "any"],
]);

/**
 * An example as an editor draft: its name and add-ons from the messages.
 * @param {(key: string) => string} t @param {string} key @param {Draft["rule"]} rule @returns {Draft}
 */
export function templateDraft(t, key, rule) {
  const names = t(`template_${key}_options`).split(",").map((s) => s.trim()).filter(Boolean);
  return { ...blankDraft(), name: t(`template_${key}_name`), rule, rows: names.map((name, n) => ({ ...blankRow(n), name })) };
}

/** @param {{ products: Product[], onProductsChange: (products: Product[]) => void }} props */
export default function OptionGroupsPanel({ products, onProductsChange }) {
  const t = useTranslations("option_groups");
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState(/** @type {Group[] | null} */ (null));
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(/** @type {{ id: string | null, draft: Draft, opened?: Group } | null} */ (null));
  // The link that opened the panel is gone once it opens: keyboard focus
  // moves to the panel's heading instead of falling to the page (rule-5a).
  const focusHeading = useCallback((/** @type {HTMLElement | null} */ el) => el?.focus(), []);

  const show = async () => {
    setOpen(true);
    if (groups) return;
    setError("");
    try {
      setGroups(await loadGroups());
    } catch {
      setError(t("load_failed"));
    }
  };

  if (!open) {
    return (
      <div className="mb-4" data-testid="option-groups-panel">
        <Pressable data-testid="option-groups-open" aria-expanded="false" onClick={show} className={LINK}>
          {t("open_cta")}
        </Pressable>
        <p className="text-xs text-fg-muted mt-1">{t("open_hint")}</p>
      </div>
    );
  }

  /** The list holds a group as soon as the server does. @param {Group} saved */
  const store = (saved) => setGroups((gs) => (gs ?? []).some((g) => g.id === saved.id) ? (gs ?? []).map((g) => (g.id === saved.id ? saved : g)) : [...(gs ?? []), saved]);
  /** @param {Group} saved */
  const keep = (saved) => {
    store(saved);
    onProductsChange(relinked(products, saved.id, saved));
    setEditing(null);
  };

  const capped = Boolean(groups && groups.length >= MAX_GROUPS);

  return (
    <Card id="option-groups-body" className="mb-4 max-w-2xl space-y-4" data-testid="option-groups-panel">
      <section aria-labelledby="option-groups-heading" ref={focusHeading} tabIndex={-1} className="space-y-1 focus:outline-none">
        <Heading level={3} size={4} variant="sans" id="option-groups-heading">{t("heading")}</Heading>
        <p className="text-xs text-fg-muted">{t("where")}</p>
      </section>
      {error && !groups && <ListLoadError inline message={error} onRetry={show} testId="option-groups-load-error" />}
      {error && groups && <InlineMessage tone="error">{error}</InlineMessage>}
      {!groups && !error && <SkeletonBlock watch className="block h-24 w-full" data-testid="option-groups-loading" />}
      {groups && groups.length === 0 && <EmptyGroups t={t} onPick={(draft) => setEditing({ id: null, draft })} />}
      {groups && groups.length > 0 && (
        <ul className="divide-y divide-border border-y border-border" data-testid="option-groups-list">
          {groups.map((g) => (
            <GroupRow key={g.id} group={g} onEdit={() => setEditing({ id: g.id, draft: draftFrom(g), opened: g })}
              onChange={(next) => {
                store(next);
                onProductsChange(relinked(products, next.id, next));
              }} />
          ))}
        </ul>
      )}
      {capped && <p className="text-xs text-fg-muted">{t("groups_cap", { max: MAX_GROUPS })}</p>}
      {/* MEH-4606: the two actions are one shape and one width (full width,
          one under the other, on a phone). */}
      <ActionRow>
        {groups && !capped && (
          <Button type="button" variant="outlined" size="sm" leadingIcon={<Plus size={16} aria-hidden="true" />} data-testid="option-group-new" onClick={() => setEditing({ id: null, draft: blankDraft() })}>
            {t("add_group")}
          </Button>
        )}
        <Button type="button" variant="outlined" size="sm" data-testid="option-groups-done" aria-expanded="true" aria-controls="option-groups-body"
          onClick={() => setOpen(false)}>
          {t("done")}
        </Button>
      </ActionRow>
      {editing && (
        <OptionGroupEditor groupId={editing.id} opened={editing.opened} initial={editing.draft} products={products} onClose={() => setEditing(null)}
          onStored={store} onSaved={keep} onDeleted={(id) => {
            setGroups((gs) => (gs ?? []).filter((g) => g.id !== id));
            onProductsChange(relinked(products, id, null));
            setEditing(null);
          }} />
      )}
    </Card>
  );
}

/** @param {{ t: any, onPick: (draft: Draft) => void }} props */
function EmptyGroups({ t, onPick }) {
  return (
    <div className="space-y-2" data-testid="option-groups-empty">
      <p className="text-sm text-fg-muted">{t("empty")}</p>
      <p className="text-xs font-medium text-text">{t("templates_label")}</p>
      <div className="flex flex-wrap gap-2">
        {TEMPLATES.map(([key, rule]) => (
          <Button key={key} type="button" variant="secondary" size="sm" data-testid="option-group-template"
            onClick={() => onPick(templateDraft(t, key, rule))}>
            {t(`template_${key}_name`)}
          </Button>
        ))}
      </div>
      <p className="text-xs text-fg-muted">{t("upsell_tip")}</p>
    </div>
  );
}

/** @param {{ group: Group, onEdit: () => void, onChange: (g: Group) => void }} props */
function GroupRow({ group, onEdit, onChange }) {
  const t = useTranslations("option_groups");
  const [busy, setBusy] = useState("");
  const rule = ruleOf(group);
  const ruleText = rule === "custom" ? t("rule_range", { min: group.min_select, max: group.max_select }) : t(`rule_${rule}`);
  /** @param {string} optionId @param {boolean} inStock */
  const flip = async (optionId, inStock) => {
    setBusy(optionId);
    try {
      onChange(await setOptionStock(group.id, optionId, inStock));
    } catch {
      showToast.error(t("stock_failed"));
    } finally {
      setBusy("");
    }
  };
  return (
    <li className="py-3 space-y-2" data-testid="option-group-row">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-text">{group.name}</p>
          <p className="text-xs text-fg-muted">
            {ruleText} · {t("dish_count", { count: group.product_ids?.length ?? 0 })}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} data-testid="option-group-edit">{t("edit_group")}</Button>
      </div>
      {/* MEH-4606: one grid, not a wrap of chips as wide as their names, so
          every add-on is the same size and the switches line up in a column. */}
      <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2" data-testid="option-stock-grid">
        {group.options.map((o) => (
          <li key={o.id} className="flex items-center justify-between gap-2 min-w-0 min-h-touch rounded-md border border-border-subtle ps-3 pe-1 py-1 text-sm text-text"
            data-testid="option-stock-tile">
            <span className={`min-w-0 break-words ${o.in_stock ? "" : "text-fg-muted line-through"}`}>{o.name}</span>
            <Switch checked={o.in_stock} disabled={busy === o.id} aria-label={t("stock_aria", { name: o.name })}
              onClick={() => flip(o.id, !o.in_stock)} data-testid="option-stock" />
          </li>
        ))}
      </ul>
    </li>
  );
}
