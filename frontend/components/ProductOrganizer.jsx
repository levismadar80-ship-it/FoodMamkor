// @ts-check
"use client";
/**
 * Module:   ProductOrganizer
 * Purpose:  Inside the dashboard's products card: the owner sets the order of
 *           her products (drag handle or arrows) and sorts them into groups
 *           (MEH-3055). Closed by default — a one-line entry under the list,
 *           the way Etsy keeps «Rearrange» as a mode, not a permanent panel.
 * Touches:  GET/PUT {basePath}/product-groups, PUT {basePath}/product-order,
 *           PUT {basePath}/products/{id}/group — basePath /producers/me (owner)
 *           or /admin/producers/{id} (admin, MEH-3472).
 * Does NOT: create, edit or delete products (ProductsSection.jsx), and does not
 *           decide display order — lib/product-display-order.js does, for both the
 *           public page and this list.
 * Placement (rule 37, delegated by Sapir 13/11 17:00Z): in the products card,
 *           under the product list, because ordering and grouping are about
 *           THESE rows; a separate tab would split one job across two screens.
 * History:  MEH-3055 (creation); MEH-3477 (products shown inside their group,
 *           order set per group, thumbnails, width cap at 1440; mark several
 *           → move to a group in one write, or to the top / end of the
 *           group); MEH-3478 («הצעת קבוצות», ProductGroupSuggest.jsx);
 *           an icon per group (28/12, ProductGroupIconPicker.jsx)
 */
import { serverTextLimit } from "@/lib/server-text-limit";
import { useEffect, useId, useRef, useState } from "react";
import { Reorder, useDragControls } from "framer-motion";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, DotsSixVertical, Trash } from "@phosphor-icons/react";
import api from "@/lib/api";
import { rangePair } from "@/lib/bidi";
import { withSeen } from "@/lib/use-seen";
import { detailToMessage } from "@/lib/errors";
import { offerUndo } from "@/lib/offer-undo";
import { showToast } from "@/lib/toast";
import { orderProducts } from "@/lib/product-display-order";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import Input from "@/components/ui/Input";
import ActionRow from "@/components/ui/ActionRow";
import HoursText from "@/components/HoursText";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import { SkeletonList } from "@/components/Skeleton";
import ProductGroupSuggest from "@/components/ProductGroupSuggest";
import Checkbox from "@/components/ui/Checkbox";
import Select from "@/components/ui/Select";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";
import TimeOfDaySelect from "@/components/ui/TimeOfDaySelect";
import SHARED from "@/lib/server-constants.json";
import { toggleInSet } from "@/lib/toggle-in-set";
import { NO_ICON, groupIcon } from "@/lib/product-group-icons";
import { GroupIconButton, GroupIconSet } from "@/components/ProductGroupIconPicker";

/** @typedef {{ id: string, name: string, position?: number|null, group_id?: string|null, image_url?: string|null }} Product */
/** @typedef {{ id: string, name: string, hours?: { start: string, end: string } | null, icon?: string | null }} Group */

const PANEL = "mb-4 max-w-2xl border border-border rounded-md p-4 space-y-6 bg-surface-card";
const ICON_BTN =
  "inline-flex items-center justify-center w-11 h-11 rounded-sm text-fg-muted hover:text-text hover:bg-black/5 disabled:opacity-50 disabled:pointer-events-none focus-visible:ring-2 focus-visible:ring-primary";

/**
 * @template T
 * @param {T[]} list
 * @param {number} from
 * @param {number} to
 * @returns {T[]}
 */
function move(list, from, to) {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/**
 * MEH-3477: lay the list out group by group in the groups' order, ungrouped
 * last — the public page's layout (lib/product-display-order.js). Stable, so the
 * order inside each group is the list's own.
 * @param {Product[]} list
 * @param {Group[]} groups
 * @returns {{ id: string, name: string, items: Product[] }[]}
 */
function sectionsOf(list, groups) {
  const known = new Set(groups.map((g) => g.id));
  const inGroup = (/** @type {Product} */ p, /** @type {string} */ id) =>
    id ? p.group_id === id : !(p.group_id && known.has(p.group_id));
  return [...groups, { id: "", name: "" }]
    .map((g) => ({ id: g.id, name: g.name, items: list.filter((p) => inGroup(p, g.id)) }))
    .filter((s) => s.items.length > 0);
}

/** The same order, each product as the list has it now. @param {Product[]} order @param {Product[]} products */
const asNow = (order, products) => {
  const byId = new Map(products.map((p) => [p.id, p]));
  return order.map((p) => byId.get(p.id) ?? p);
};

/** @param {Product[]} list @param {Group[]} groups */
const regroup = (list, groups) => sectionsOf(list, groups).flatMap((s) => s.items);

/**
 * MEH-3472: `basePath` is the only difference between the owner and the
 * admin. The owner writes /producers/me/...; the admin edit page passes
 * /admin/producers/{id}, whose routes run the same service
 * (backend/app/services/product_organize.py) with drafts in scope.
 * `onGroupsChange` (optional) is told after a group list is saved, so a
 * sibling that shows group names (the admin import panel) can re-read them.
 * @param {{ products: Product[], onProductsChange: (next: Product[]) => void, basePath?: string, onGroupsChange?: () => void, beforeOrder?: () => Promise<void> | null }} props
 *   beforeOrder: awaited before the order is saved: the server wants exactly the rows it has
 */
export default function ProductOrganizer({ products, onProductsChange, basePath = "/producers/me", onGroupsChange, beforeOrder }) {
  const t = useTranslations("settings.products.organize");
  const tList = useTranslations("registration.list");
  const tA11y = useTranslations("a11y");
  const tCommon = useTranslations("common");
  const tError = useTranslations("error");
  const [open, setOpen] = useState(false);
  /** @type {[Group[], (g: Group[]) => void]} */
  const [groups, setGroups] = useState(/** @type {Group[]} */ ([]));
  // Unknown groups are never shown as none: each save sends the whole list and
  // the server deletes the groups missing from it.
  const [groupsRead, setGroupsRead] = useState(/** @type {"loading" | "ok" | "failed"} */ ("loading"));
  const [groupsAttempt, setGroupsAttempt] = useState(0);
  /** @type {[Product[], (p: Product[]) => void]} */
  const [order, setOrder] = useState(/** @type {Product[]} */ ([]));
  const orderRef = useRef(/** @type {Product[]} */ ([]));
  const groupsRef = useRef(/** @type {Group[]} */ ([])); // the list as last read or saved, for the next save
  const groupSaves = useRef(/** @type {Promise<any>} */ (Promise.resolve()));
  // The last order the server accepted: what a failed save rolls back to.
  const confirmedRef = useRef(/** @type {Product[]} */ ([]));
  // One order PUT in flight at a time; clicks made meanwhile collapse into
  // the latest order, sent when the current one returns. Without this, fast
  // arrow clicks race and an older order can be the one that lands.
  const inFlightRef = useRef(false);
  const pendingRef = useRef(/** @type {Product[] | null} */ (null));
  const productsRef = useRef(products);
  useEffect(() => {
    productsRef.current = products;
    orderRef.current = asNow(orderRef.current, products);
    confirmedRef.current = asNow(confirmedRef.current, products);
  }, [products]);
  // The order is this card's; what each product says is the list's. Kept as
  // whole products, a name edited above while this card was open stayed old here.
  const shown = asNow(order, products);

  // Rebuilt when the organizer opens AND whenever the set of products changes
  // underneath it (a product added or deleted in the list above), so a save
  // never sends — or writes back — a stale set.
  const idKey = products.map((p) => p.id).sort().join(",");
  useEffect(() => {
    if (!open) return;
    const ordered = orderProducts(products);
    setOrder(ordered);
    orderRef.current = ordered;
    confirmedRef.current = ordered;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- snapshot per open / product set
  }, [open, idKey]);

  // Fetched on open, not on mount: the dashboard loads this card for every
  // owner, and most will never open it. Re-read when the product set changes
  // too (MEH-3472): an admin import can add groups while the organizer is
  // open, and saving the old list would delete them.
  useEffect(() => {
    if (!open) return;
    let cancelled = false; // a late answer never replaces a newer one
    api
      .get(`${basePath}/product-groups`)
      .then((r) => {
        if (cancelled) return;
        const read = Array.isArray(r.data) ? r.data : [];
        groupsRef.current = read; // with the state, not in an effect: a tap can come before it
        setGroups(read);
        setGroupsRead("ok");
      })
      .catch(() => {
        if (!cancelled) setGroupsRead("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [open, basePath, idKey, groupsAttempt]);

  // MEH-3477: a new group list (loaded, added, renamed, deleted) re-lays the
  // list out by group. Display only — positions are saved on the next move.
  useEffect(() => {
    if (!open) return;
    const regrouped = regroup(orderRef.current, groups);
    setOrder(regrouped);
    orderRef.current = regrouped;
    confirmedRef.current = regroup(confirmedRef.current, groups);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-lay on a new group list only
  }, [groups]);

  /** @param {unknown} err */
  const fail = (err) =>
    showToast.error(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("save_failed"));

  /** @param {Product[]} next */
  const reorderLocal = (next) => {
    setOrder(next);
    orderRef.current = next;
  };

  /** @param {Product[]} next */
  const saveOrder = async (next) => {
    if (inFlightRef.current) {
      pendingRef.current = next;
      return;
    }
    inFlightRef.current = true;
    try {
      const waiting = beforeOrder?.();
      if (waiting) await waiting;
      await api.put(`${basePath}/product-order`, { product_ids: next.map((p) => p.id) });
      confirmedRef.current = next;
      const pos = new Map(next.map((p, i) => [p.id, i]));
      // Merge positions into the CURRENT list, never replace it with this
      // snapshot: rows added or deleted meanwhile must survive.
      onProductsChange(productsRef.current.map((p) => (pos.has(p.id) ? { ...p, position: pos.get(p.id) } : p)));
      inFlightRef.current = false;
      const queued = pendingRef.current;
      pendingRef.current = null;
      if (queued) saveOrder(queued);
      else showToast.success(t("saved"));
    } catch (err) {
      inFlightRef.current = false;
      pendingRef.current = null;
      reorderLocal(confirmedRef.current);
      fail(err);
    }
  };

  /**
   * MEH-3477: the order is set inside a group; the saved list is the groups
   * laid end to end.
   * @param {string} sectionId @param {Product[]} items
   */
  const withSection = (sectionId, items) =>
    sectionsOf(orderRef.current, groups).flatMap((s) => (s.id === sectionId ? items : s.items));

  /** @param {string} sectionId @param {Product[]} items @param {number} from @param {number} to */
  const moveProduct = (sectionId, items, from, to) => {
    const next = withSection(sectionId, move(items, from, to));
    reorderLocal(next);
    saveOrder(next);
  };

  /** Same key the backend matches group names by (strip + casefold). @param {string} n */
  const nameKey = (n) => n.trim().toLocaleLowerCase();

  /**
   * The whole list goes on every write. A group's serving hours (MEH-4572)
   * go only for `hoursFor`: the server keeps hours a group is sent without,
   * so a rename from a stale tab never clears hours set elsewhere. Its icon
   * goes only when this change sets it, for the same reason.
   * Saves run one after the other and `change` gets the list the last one
   * left, so two quick clicks (or a rename that a click ends) both land.
   * @param {(now: Group[]) => { id?: string, name: string, hours?: Group["hours"], icon?: string | null }[]} change
   * @param {string | null} [hoursFor]
   * @param {Group[]} [opened] the list it changes, when not the one on screen (MEH-3625)
   * @param {(err: unknown) => void} [onFail] says why it was not saved
   */
  const saveGroups = (change, hoursFor = null, opened = undefined, onFail = fail) => {
    const done = groupSaves.current.then(() => putGroups(change, hoursFor, opened ?? groupsRef.current, onFail));
    groupSaves.current = done.catch(() => /* keeps the save queue going; the failure itself reaches onFail through done */ null);
    return done;
  };

  /** @param {(now: Group[]) => { id?: string, name: string, hours?: Group["hours"], icon?: string | null }[]} change @param {string | null} hoursFor @param {Group[]} opened @param {(err: unknown) => void} onFail */
  const putGroups = async (change, hoursFor, opened, onFail) => {
    const iconWas = new Map(opened.map((g) => [g.id, g.icon ?? null]));
    const sent = change(opened).map(({ hours, icon = null, ...g }) => ({
      ...g,
      ...((hoursFor && g.id === hoursFor) || (!g.id && hours) ? { hours: hours ?? null } : {}),
      ...(icon !== (iconWas.get(g.id ?? "") ?? null) ? { icon } : {}),
    }));
    try {
      const r = await api.put(`${basePath}/product-groups`, withSeen({ groups: sent }, { groups: opened }));
      groupsRef.current = r.data;
      setGroups(r.data);
      onGroupsChange?.();
      return /** @type {Group[]} */ (r.data);
    } catch (err) {
      onFail(err);
      return null;
    }
  };

  /** @param {string} productId @param {string} groupId */
  const assign = async (productId, groupId) => {
    try {
      const r = await api.put(`${basePath}/products/${productId}/group`, {
        group_id: groupId || null,
      });
      setUndo(null);  // review: an undo after a manual change would clobber it
      const patch = (/** @type {Product} */ p) => (p.id === productId ? { ...p, group_id: r.data.group_id } : p);
      reorderLocal(regroup(orderRef.current.map(patch), groups));
      confirmedRef.current = regroup(confirmedRef.current.map(patch), groups);
      onProductsChange(productsRef.current.map(patch));
      showToast.success(t("saved"));
    } catch (err) {
      fail(err);
    }
  };

  /** @param {string} id */
  const deleteGroup = async (id) => {
    const place = groupsRef.current.findIndex((g) => g.id === id);
    const gone = groupsRef.current[place];
    const members = productsRef.current.filter((p) => p.group_id === id).map((p) => p.id);
    const saved = await saveGroups((now) => now.filter((g) => g.id !== id));
    if (!saved) return;
    setUndo(null);
    const clear = (/** @type {Product} */ p) => (p.group_id === id ? { ...p, group_id: null } : p);
    reorderLocal(orderRef.current.map(clear));
    confirmedRef.current = confirmedRef.current.map(clear);
    onProductsChange(productsRef.current.map(clear));
    if (!gone) {
      showToast.success(t("group_deleted"));
      return;
    }
    offerUndo({
      message: t("group_deleted"),
      label: tCommon("undo"),
      failed: t("group_undo_failed"),
      retry: tError("retry"),
      undo: groupBack(gone, place, members),
    });
  };

  /**
   * «ביטול» on a deleted group: the name, the hours, the icon and the place in the list,
   * then the products that are still in no group.
   * @param {Group} gone @param {number} place @param {string[]} members
   */
  const groupBack = (gone, place, members) => {
    // The server gives it a new id. Kept, so a second try after a failed move
    // does not make the group twice.
    /** @type {{ id: string, list: Group[] } | null} */
    let made = null;
    // «ביטול» says itself that it failed, with a retry; add the server's reason
    // when it gave one.
    const whyOnly = (/** @type {any} */ err) => err?.response?.data?.detail && fail(err);
    return async () => {
      if (!made) {
        const known = new Set(groupsRef.current.map((g) => g.id));
        const { name, hours, icon } = gone;
        const saved = await saveGroups((now) => [...now.slice(0, place), { name, hours, icon }, ...now.slice(place)], null, undefined, whyOnly);
        if (!saved) return false;
        const back = saved.find((g) => !known.has(g.id));
        if (!back) return false;
        made = { id: back.id, list: saved };
      }
      const free = productsRef.current.filter((p) => members.includes(p.id) && !p.group_id).map((p) => p.id);
      if (free.length) await writeMoves([[made.id, free]], made.list);
      return true;
    };
  };

  // MEH-3477: the products the owner marked (ids).
  const [selected, setSelected] = useState(/** @type {Set<string>} */ (new Set()));
  /** @param {string} id */
  const toggle = (id) => setSelected((cur) => toggleInSet(cur, id));

  // Review: a marked product that was deleted meanwhile is not counted or sent.
  const marked = new Set(order.filter((p) => selected.has(p.id)).map((p) => p.id));

  /** @param {Record<string, string|null>} groupOf  product id → its new group */
  const applyGroups = (groupOf) => {
    const patch = (/** @type {Product} */ p) => (p.id in groupOf ? { ...p, group_id: groupOf[p.id] } : p);
    return patch;
  };

  /**
   * MEH-3477: one write for many products. `moves` is [group_id|null, ids][].
   * @param {[string|null, string[]][]} moves @param {Group[]} [list]
   */
  const writeMoves = async (moves, list = groups) => {
    await api.put(`${basePath}/product-groups/assign`, {
      moves: moves.map(([group_id, product_ids]) => ({ group_id, product_ids })),
    });
    const patch = applyGroups(Object.fromEntries(moves.flatMap(([gid, ids]) => ids.map((id) => [id, gid]))));
    reorderLocal(regroup(orderRef.current.map(patch), list));
    confirmedRef.current = regroup(confirmedRef.current.map(patch), list);
    onProductsChange(productsRef.current.map(patch));
  };

  /** @param {string} groupId  "" = no group */
  const moveSelected = async (groupId) => {
    const ids = [...marked];
    if (!ids.length) return;
    try {
      await writeMoves([[groupId || null, ids]]);
      setUndo(null);
      setSelected(new Set());
      const name = groups.find((g) => g.id === groupId)?.name;
      showToast.success(name && ids.length > 1 ? t("moved_toast", { count: ids.length, group: name }) : t("saved"));
    } catch (err) {
      fail(err);
    }
  };

  /** MEH-3477: the marked products of each group to its top or end, in their order. @param {"top"|"end"} edge */
  const moveSelectedToEdge = (edge) => {
    const next = sectionsOf(orderRef.current, groups).flatMap((s) => {
      const marked = s.items.filter((p) => selected.has(p.id));
      const rest = s.items.filter((p) => !selected.has(p.id));
      return edge === "top" ? [...marked, ...rest] : [...rest, ...marked];
    });
    reorderLocal(next);
    saveOrder(next);
  };

  // MEH-3478: the last saved suggestion, for «ביטול»: the products it moved
  // (all had no group before) and the groups it created. Any other change in
  // the organizer clears it, so «ביטול» never undoes the owner's own work.
  const [undo, setUndo] = useState(/** @type {{ ids: string[], created: string[] } | null} */ (null));

  /** @param {{ id: string|null, name: string, product_ids: string[] }[]} list */
  const applySuggestion = async (list) => {
    // Review: build on the server's list, not the one loaded with the page —
    // a PUT of a stale list would delete a group added elsewhere meanwhile.
    let current = groups;
    try {
      const r = await api.get(`${basePath}/product-groups`);
      if (Array.isArray(r.data)) current = r.data;
    } catch (err) {
      fail(err); // saving the page's older list could delete a newer group
      return false;
    }
    const known = new Set(current.map((g) => nameKey(g.name)));
    const added = list.filter((g) => !g.id && !known.has(nameKey(g.name)));
    const saved = added.length ? await saveGroups((now) => [...now, ...added.map((g) => ({ name: g.name.trim() }))], null, current) : current;
    if (!saved) return false;
    const created = saved.filter((g) => !current.some((c) => c.id === g.id)).map((g) => g.id);
    const idOf = (/** @type {{ id: string|null, name: string }} */ g) =>
      g.id || saved.find((x) => nameKey(x.name) === nameKey(g.name))?.id || null;
    /** @type {[string|null, string[]][]} */
    const moves = list.map((g) => [idOf(g), g.product_ids]);
    try {
      await writeMoves(moves, saved);
      setUndo({ ids: list.flatMap((g) => g.product_ids), created });
      return true;
    } catch (err) {
      fail(err);
      // The moves did not land: take back the empty groups this step created.
      if (created.length) await saveGroups((now) => now.filter((g) => !created.includes(g.id)), null, saved);
      return false;
    }
  };

  const [undoing, setUndoing] = useState(false);
  const undoSuggestion = async () => {
    setUndoing(true);
    await putSuggestionBack();
    setUndoing(false);
  };
  const putSuggestionBack = async () => {
    if (!undo) return;
    const live = new Set(productsRef.current.map((p) => p.id));
    const ids = undo.ids.filter((id) => live.has(id));
    try {
      if (ids.length) await writeMoves([[null, ids]]);
    } catch (err) {
      fail(err);
      return;
    }
    const rest = groups.filter((g) => !undo.created.includes(g.id));
    if (rest.length !== groups.length && !(await saveGroups((now) => now.filter((g) => !undo.created.includes(g.id))))) return;
    setUndo(null);
  };

  if (products.length < 2) return null;

  if (!open) {
    return (
      <div className="mb-4" data-testid="product-organizer">
        <Pressable
          type="button"
          data-testid="product-organizer-open"
          aria-expanded="false"
          aria-controls="product-organizer-panel"
          onClick={() => setOpen(true)}
          className="inline-flex items-center min-h-touch text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
        >
          {t("open_cta")}
        </Pressable>
        <p className="text-xs text-fg-muted mt-1">{t("open_hint")}</p>
      </div>
    );
  }

  const doneButton = (
    // MEH-4606: the same action as «סגירת התוספות» in the add-ons panel,
    // in the same shape (a pill, full width on a phone).
    <ActionRow>
      <Button
        type="button"
        variant="outlined"
        size="sm"
        data-testid="product-organizer-done"
        aria-expanded="true"
        aria-controls="product-organizer-panel"
        onClick={() => setOpen(false)}
      >
        {t("done_cta")}
      </Button>
    </ActionRow>
  );

  if (groupsRead !== "ok") {
    return (
      <div id="product-organizer-panel" className={PANEL} data-testid="product-organizer">
        {groupsRead === "failed" ? (
          <ListLoadError
            message={tList("load_error")}
            onRetry={() => {
              setGroupsRead("loading");
              setGroupsAttempt((n) => n + 1);
            }}
            testId="product-groups-error"
            className="py-4"
          />
        ) : (
          <SkeletonList count={3} label={tA11y("loading")} />
        )}
        {doneButton}
      </div>
    );
  }

  return (
    <div
      id="product-organizer-panel"
      className={PANEL}
      data-testid="product-organizer"
    >
      <GroupsEditor groups={groups} onSave={(change, hoursFor) => { setUndo(null); return saveGroups(change, hoursFor); }} onDelete={deleteGroup} t={t} />

      <ProductGroupSuggest
        basePath={basePath}
        products={sectionsOf(shown, groups).find((s) => s.id === "")?.items || []}
        onApply={applySuggestion}
        t={t}
      />
      {undo && (
        <div className="flex items-center gap-3" data-testid="group-suggestion-saved">
          <InlineMessage tone="success">{t("suggest_saved")}</InlineMessage>
          <Button type="button" size="sm" variant="text" loading={undoing} onClick={undoSuggestion}>
            {t("suggest_undo")}
          </Button>
        </div>
      )}

      <section aria-labelledby="product-order-heading">
        <h3 id="product-order-heading" className="text-sm font-medium text-text">
          {t("order_heading")}
        </h3>
        <p className="text-xs text-fg-muted mt-1 mb-3">
          {t(groups.length ? "order_where_sections" : "order_where")}
        </p>
        {marked.size > 0 && (
          <SelectionBar
            count={marked.size}
            groups={groups}
            onMove={moveSelected}
            onEdge={moveSelectedToEdge}
            onClear={() => setSelected(new Set())}
            t={t}
          />
        )}
        <div data-testid="product-order-list" className="space-y-4">
          {sectionsOf(shown, groups).map((s) => (
            <section key={s.id || "none"} data-testid="product-order-section" data-group={s.id}>
              {groups.length > 0 && (
                <h4 className="text-xs font-medium text-fg-muted mb-1 truncate own-direction" title={s.name || t("product_group_none")}>
                  {s.name || t("product_group_none")}
                </h4>
              )}
              <Reorder.Group
                axis="y"
                values={s.items}
                onReorder={(items) => reorderLocal(withSection(s.id, items))}
                className="divide-y divide-border border-y border-border"
              >
                {s.items.map((p, i) => (
                  <OrderRow
                    key={p.id}
                    product={p}
                    index={i}
                    last={s.items.length - 1}
                    groups={groups}
                    onDrop={() => saveOrder(orderRef.current)}
                    onMove={(from, to) => moveProduct(s.id, s.items, from, to)}
                    onAssign={assign}
                    checked={selected.has(p.id)}
                    onToggle={() => toggle(p.id)}
                    t={t}
                  />
                ))}
              </Reorder.Group>
            </section>
          ))}
        </div>
      </section>

      {doneButton}
    </div>
  );
}

/**
 * @param {{
 *   product: Product, index: number, last: number, groups: Group[],
 *   onDrop: () => void, onMove: (from: number, to: number) => void,
 *   onAssign: (productId: string, groupId: string) => void, t: (k: string, v?: any) => string,
 *   checked: boolean, onToggle: () => void,
 * }} props
 */
function OrderRow({ product, index, last, groups, onDrop, onMove, onAssign, checked, onToggle, t }) {
  const controls = useDragControls();
  const selectId = `product-group-${product.id}`;
  return (
    <Reorder.Item
      value={product}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2 bg-surface-card"
      data-testid="product-order-row"
      data-name={product.name}
    >
      {/* MEH-3477: 44px tap target around a native checkbox. */}
      <Checkbox
        className="shrink-0 inline-flex items-center justify-center w-11 h-11"
        checked={checked}
        onChange={onToggle}
        aria-label={t("select_aria", { name: product.name })}
      >
      </Checkbox>
      <IconButton
        type="button"
        label={t("drag_aria", { name: product.name })}
        onPointerDown={(e) => controls.start(e)}
        className={`${ICON_BTN} cursor-grab touch-none hidden sm:inline-flex`}
      >
        <DotsSixVertical size={20} aria-hidden="true" />
      </IconButton>
      <Thumb url={product.image_url} />
      {/* At 375 a single line leaves the name no room once the checkbox, the
          thumbnail, the select and two 44px arrows are in it: the row wraps,
          name on the first line, group + arrows on the second. Drag needs a
          pointer and is hidden below sm; the arrows do the same job there. */}
      <span className="flex-1 min-w-0 text-sm text-text line-clamp-2">{product.name}</span>
      <span className="flex items-center gap-2 basis-full min-w-0 sm:basis-auto">
        {groups.length > 0 && (
          <>
            <label htmlFor={selectId} className="sr-only">
              {t("product_group_label", { name: product.name })}
            </label>
            <Select inline size="xs"
              id={selectId}
              data-testid="product-group-select"
              value={product.group_id || ""}
              onChange={(e) => onAssign(product.id, e.target.value)}
              title={groups.find((g) => g.id === product.group_id)?.name || t("product_group_none")}
              className="flex-1 min-w-0 sm:flex-none sm:w-48 truncate min-h-touch"
            >
              <option value="">{t("product_group_none")}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </>
        )}
        <span className="flex items-center ms-auto">
          <IconButton
            type="button"
            data-testid="product-move-up"
            label={t("move_up_aria", { name: product.name })}
            disabled={index === 0}
            onClick={() => onMove(index, index - 1)}
            className={ICON_BTN}
          >
            <ArrowUp size={18} aria-hidden="true" />
          </IconButton>
          <IconButton
            type="button"
            data-testid="product-move-down"
            label={t("move_down_aria", { name: product.name })}
            disabled={index === last}
            onClick={() => onMove(index, index + 1)}
            className={ICON_BTN}
          >
            <ArrowDown size={18} aria-hidden="true" />
          </IconButton>
        </span>
      </span>
    </Reorder.Item>
  );
}

// MEH-3477: 40px square, the same box with or without a photo, so names line up.
const THUMB_PX = 80; // delivered at 2× the 40px box

/** @param {{ url?: string|null }} props */
function Thumb({ url }) {
  if (!url) {
    return <span data-testid="product-thumb-empty" aria-hidden="true" className="shrink-0 w-10 h-10 rounded-sm bg-border/60" />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a 40px thumbnail; Cloudinary already sizes it
    <img
      src={optimizeCloudinary(url, { aspectRatio: IMAGE_RATIOS.square, width: THUMB_PX })}
      alt=""
      loading="lazy"
      className="shrink-0 w-10 h-10 rounded-sm object-cover"
    />
  );
}

/**
 * MEH-3477: what the owner can do with the products she marked — Shopify's
 * «Move items» and Etsy's «Change section», in one bar above the list.
 * @param {{
 *   count: number, groups: Group[], onMove: (groupId: string) => void,
 *   onEdge: (edge: "top"|"end") => void, onClear: () => void, t: (k: string, v?: any) => string,
 * }} props
 */
function SelectionBar({ count, groups, onMove, onEdge, onClear, t }) {
  return (
    <div
      data-testid="product-selection-bar"
      className="mb-3 flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-surface-card p-2"
    >
      <span className="text-sm font-medium text-text">{t("selected_count", { count })}</span>
      {groups.length > 0 && (
        <>
          <label htmlFor="move-selected-group" className="sr-only">{t("move_to_group")}</label>
          <Select inline size="xs"
            id="move-selected-group"
            value="__"
            onChange={(e) => onMove(e.target.value)}
            className="min-h-touch max-w-[min(12rem,75vw)] truncate"
          >
            <option value="__" disabled>{t("move_to_group")}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
            <option value="">{t("product_group_none")}</option>
          </Select>
        </>
      )}
      <Button type="button" size="sm" variant="ghost" onClick={() => onEdge("top")}>{t("move_top")}</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => onEdge("end")}>{t("move_bottom")}</Button>
      <Button type="button" size="sm" variant="text" onClick={onClear}>{t("clear_selection")}</Button>
    </div>
  );
}

/**
 * @param {{
 *   groups: Group[],
 *   onSave: (change: (now: Group[]) => { id?: string, name: string, hours?: Group["hours"], icon?: string | null }[], hoursFor?: string) => Promise<Group[] | null>,
 *   onDelete: (id: string) => void,
 *   t: (k: string, v?: any) => string,
 * }} props
 */
function GroupsEditor({ groups, onSave, onDelete, t }) {
  const [draft, setDraft] = useState("");
  // Bumped when a rename is refused, so the inputs remount with the stored name.
  const [rev, setRev] = useState(0);
  /** @param {import("react").FormEvent} e */
  const add = async (e) => {
    e.preventDefault();
    const name = draft.trim();
    if (!name) return;
    // Icons hidden for every group: a new one comes without an icon too.
    const saved = await onSave((now) => [...now, now.length && now.every((g) => g.icon === NO_ICON) ? { name, icon: NO_ICON } : { name }]);
    if (!saved) return;
    setDraft("");
    showToast.success(t("saved"));
  };
  /** @param {string} id @param {string} name */
  const rename = async (id, name) => {
    const clean = name.trim();
    const current = groups.find((g) => g.id === id);
    if (!current || current.name === clean) return;
    const saved = clean ? await onSave((now) => now.map((g) => (g.id === id ? { ...g, name: clean } : g))) : null;
    if (saved) showToast.success(t("saved"));
    else setRev((r) => r + 1);
  };
  /** @param {string} id @param {number} by */
  const reorder = (id, by) =>
    onSave((now) => {
      const from = now.findIndex((g) => g.id === id);
      return now[from] && now[from + by] ? move(now, from, from + by) : now;
    });
  /** MEH-4572 chunk D @param {string} id @param {Group["hours"]} hours */
  const setHours = (id, hours) => onSave((now) => now.map((g) => (g.id === id ? { ...g, hours } : g)), id);
  // The group whose set of icons is open: one at a time.
  const [iconsFor, setIconsFor] = useState(/** @type {string | null} */ (null));
  const list = useRef(/** @type {HTMLUListElement | null} */ (null));
  /** @param {string} id @param {string} icon */
  const setIcon = async (id, icon) => {
    if (!(await onSave((now) => now.map((g) => (g.id === id ? { ...g, icon } : g))))) return;
    // The set closes, so the focus goes back to the button that opened it.
    /** @type {HTMLElement | null | undefined} */ (list.current?.querySelector('[data-testid="product-group-icon-open"][aria-expanded="true"]'))?.focus();
    setIconsFor(null);
    showToast.success(t("saved"));
  };
  const iconsShown = groups.some((g) => groupIcon(g));
  const iconsOff = groups.some((g) => g.icon === NO_ICON);
  // Hidden for every group, or back to the ones matched by name.
  const toggleIcons = async () => {
    const icon = iconsShown ? NO_ICON : null;
    if (await onSave((now) => now.map((g) => ({ ...g, icon })))) showToast.success(t("saved"));
  };

  return (
    <section aria-labelledby="product-groups-heading" data-testid="product-groups-editor">
      <h3 id="product-groups-heading" className="text-sm font-medium text-text">
        {t("groups_heading")}
      </h3>
      <p className="text-xs text-fg-muted mt-1 mb-3">{t("groups_where")}</p>
      {groups.length === 0 ? (
        <p className="text-sm text-fg-muted mb-3" data-testid="product-groups-empty">
          {t("groups_empty")}
        </p>
      ) : (
        <>
        <p className="text-xs text-fg-muted mb-3">{t("group_icons_hint")}</p>
        <ul ref={list} className="divide-y divide-border border-y border-border mb-3">
          {groups.map((g, i) => (
            <li key={g.id} className="py-2" data-testid="product-group-row">
              <div className="flex flex-wrap items-center gap-2">
              <GroupIconButton group={g} open={iconsFor === g.id} onToggle={() => setIconsFor(iconsFor === g.id ? null : g.id)} t={t} />
              <Input inline size="xs"
                key={`${g.name}:${rev}`}
                data-testid="product-group-name"
                defaultValue={g.name}
                {...serverTextLimit(SHARED.product_group_name_max)}
                aria-label={t("group_rename_aria", { name: g.name })}
                onBlur={(e) => rename(g.id, e.target.value)}
                className="flex-1 min-w-0 basis-40 min-h-touch"
              />
              <GroupHours group={g} onSave={(hours) => setHours(g.id, hours)} t={t}>
              <IconButton
                type="button"
                label={t("move_up_aria", { name: g.name })}
                disabled={i === 0}
                onClick={() => reorder(g.id, -1)}
                className={ICON_BTN}
              >
                <ArrowUp size={18} aria-hidden="true" />
              </IconButton>
              <IconButton
                type="button"
                label={t("move_down_aria", { name: g.name })}
                disabled={i === groups.length - 1}
                onClick={() => reorder(g.id, 1)}
                className={ICON_BTN}
              >
                <ArrowDown size={18} aria-hidden="true" />
              </IconButton>
              <IconButton
                type="button"
                data-testid="product-group-delete"
                label={t("group_delete_aria", { name: g.name })}
                onClick={() => onDelete(g.id)}
                // Apart from the arrows, which are pressed again and again (29/12).
                className={`${ICON_BTN} ms-6`}
              >
                <Trash size={18} aria-hidden="true" />
              </IconButton>
              </GroupHours>
              </div>
              {iconsFor === g.id && <GroupIconSet group={g} onPick={(icon) => setIcon(g.id, icon)} t={t} />}
            </li>
          ))}
        </ul>
        </>
      )}
      {(iconsShown || iconsOff) && (
        <Button type="button" variant="text" size="sm" onClick={toggleIcons} className="mb-3" data-testid="product-group-icons-toggle">
          {iconsShown ? t("group_icons_off") : t("group_icons_on")}
        </Button>
      )}
      <form onSubmit={add} className="flex flex-wrap items-end gap-2">
        <span className="flex-1 min-w-0 basis-32">
          <label htmlFor="new-product-group" className="block text-xs text-fg-muted mb-1">
            {t("group_add_label")}
          </label>
          <Input inline size="xs"
            id="new-product-group"
            data-testid="product-group-new"
            value={draft}
            {...serverTextLimit(SHARED.product_group_name_max)}
            placeholder={t("group_add_placeholder")}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full min-h-touch"
          />
        </span>
        <Button
          type="submit"
          variant="outlined"
          size="sm"
          data-testid="product-group-add"
          disabled={!draft.trim()}
          className="shrink-0"
        >
          {t("group_add_cta")}
        </Button>
      </form>
    </section>
  );
}

/**
 * MEH-4572 chunk D: the hours a group's dishes are served («ארוחת בוקר»
 * 08:00–12:00). In a site order its dishes take only a time that starts
 * inside them. Closed, it is one line that says the hours or «כל היום».
 * The arrows and the bin (`children`) share that line, so a phone has two rows
 * per group and not three; the open panel takes the full width under it.
 * @param {{ group: Group, onSave: (hours: Group["hours"]) => Promise<Group[] | null>, t: (k: string, v?: any) => string, children: import("react").ReactNode }} props
 */
/** «שעות הגשה: 08:00–12:00», the hours as one left-to-right run. @param {any} t @param {{ start: string, end: string }} hours */
function groupHoursText(t, hours) {
  const [start, end] = rangePair(hours.start, hours.end);
  return t("group_hours_set", { start, end });
}

function GroupHours({ group, onSave, t, children }) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const opener = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const panelId = useId();
  const bad = Boolean(start && end && start >= end);
  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };
  /** @param {Group["hours"]} hours */
  const save = async (hours) => {
    if (await onSave(hours)) close();
  };
  const toggle = () => {
    if (open) return close();
    setStart(group.hours?.start ?? "");
    setEnd(group.hours?.end ?? "");
    setOpen(true);
  };
  return (
    <>
      <div className="flex grow sm:grow-0 items-center justify-between gap-2">
      <Pressable
        ref={opener}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className="min-h-touch sm:min-w-36 text-start text-xs font-medium text-primary hover:underline"
        data-testid="product-group-hours-open"
      >
          {group.hours ? <HoursText text={groupHoursText(t, group.hours)} /> : t("group_hours_none")}
          <span className="sr-only"> ({group.name})</span>
      </Pressable>
      <div className="flex gap-2">{children}</div>
      </div>
      {open && (
        <div id={panelId} className="basis-full flex flex-col gap-2 pt-1" data-testid="product-group-hours">
          <p className="text-xs text-fg-muted">{t("group_hours_help")}</p>
          <div className="flex flex-wrap gap-3">
            <TimeOfDaySelect optional label={t("group_hours_from")} ariaLabel={`${t("group_hours_from")} · ${group.name}`} value={start} onChange={setStart} testId="product-group-hours-from" />
            <TimeOfDaySelect optional label={t("group_hours_to")} ariaLabel={`${t("group_hours_to")} · ${group.name}`} value={end} onChange={setEnd} testId="product-group-hours-to" />
          </div>
          {bad && <InlineMessage tone="error">{t("group_hours_bad")}</InlineMessage>}
          <ActionRow>
            <Button type="button" size="sm" disabled={!start || !end || bad} onClick={() => save({ start, end })} data-testid="product-group-hours-save">
              {t("group_hours_save")}
            </Button>
            {group.hours && (
              <Button type="button" size="sm" variant="outlined" onClick={() => save(null)} data-testid="product-group-hours-clear">
                {t("group_hours_clear")}
              </Button>
            )}
            <Button type="button" size="sm" variant="outlined" onClick={close}>
              {t("group_hours_cancel")}
            </Button>
          </ActionRow>
        </div>
      )}
    </>
  );
}
