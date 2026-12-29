// @ts-check
"use client";

/**
 * Module:   use-review-checklist
 * Purpose:  State for the pre-approval review checklist. MEH-1399 Phase 2
 *           switched the source from a frozen constant to the API and made the
 *           ticks PERSIST per producer, with who and when.
 * Touches:  GET /admin/checklist-items (the list, active only) and
 *           GET/PUT /admin/producers/{id}/review-checks (the audit trail).
 * Does NOT: perform the approve request — that stays in use-admin-producers.js
 *           (`quickApprove`), passed in here as `approve`. And it does not gate
 *           approval: the confirm dialog is soft, exactly as in Phase 1.
 * Related:  ./AdminReviewChecklist.jsx (presentation),
 *           backend/app/routers/admin_checklist.py (the four endpoints),
 *           frontend/lib/admin-review-checklist.js (the confirm-copy helper;
 *           the Phase 1 item array is gone, MEH-2954 — the items are rows).
 * History:  MEH-1396 (creation, static + session-local);
 *           MEH-1399 (items from API, ticks persisted);
 *           MEH-2175 (soft confirm fails closed when the list is unknown;
 *           state updaters made pure).
 */

import { useCallback, useRef, useState } from "react";
import api from "@/lib/api";
import { useUserApi } from "@/lib/use-api";
import { toggleInSet } from "@/lib/toggle-in-set";

export function useReviewChecklist(approve) {
  const [openId, setOpenId] = useState(null);
  // Mirrors `openId` so `toggleOpen` can read the CURRENT value without a
  // state updater. See the note on `toggleOpen` for why the state value is
  // not good enough there.
  const openIdRef = useRef(null);
  // { [producerId]: Set<itemId> } — mirrors what the server has recorded.
  const [checked, setChecked] = useState({});
  // { [producerId]: "loading" | "ok" | "failed" } — the read of those ticks.
  // Ticking is possible only on "ok": the save sends the whole set, so one
  // built on ticks that were not (re)read would delete what is missing.
  const [checksRead, setChecksRead] = useState({});
  // { [producerId]: n } — the newest request; an older answer is dropped.
  const checksSeq = useRef({});
  const [approveConfirm, setApproveConfirm] = useState(null);
  // Producer ids with an in-flight save, so the row can show it is working.
  //
  // MEH-2175: this used to add "and a second click cannot race the first",
  // which the code does not deliver — the checkbox has no `disabled`, so a
  // second click lands. The COMMENT is what changed, deliberately, and not the
  // markup: `toggleItem` is optimistic on purpose (see its note below), so
  // disabling the box while a save is in flight would make an admin ticking
  // seven items wait out seven round-trips — the exact cost that design
  // avoids. A redundant second click re-sends the same set and the server's
  // response is authoritative either way, so there is nothing to race.
  const [saving, setSaving] = useState({});

  // Active only. A retired item must never be offered to an admin working a
  // business — the settings screen is the one that asks for all of them.
  // One cached read (MEH-4467); a retry reads again with no deduping.
  const itemsRead = useUserApi("/admin/checklist-items", { dedupingInterval: 0 });
  const itemsFailed = Boolean(itemsRead.error) && !itemsRead.isValidating;
  // The active items. `null` = not loaded yet (or a retry in flight), which is
  // NOT the same as `[]` (an admin who deactivated everything) — the component
  // renders those two differently, so they must stay distinguishable. A
  // failed read is `[]` plus `itemsError`, as before.
  let items = itemsRead.error ? null : (itemsRead.data ?? null);
  if (itemsFailed) items = [];
  const itemsError = itemsFailed;
  // MEH-2175: whether the list is KNOWN, tracked as its own fact rather than
  // inferred from a count. `items` collapses three worlds into one falsy
  // length — not fetched yet, fetch failed, and an admin genuinely deactivated
  // everything — and only the third is a real "nothing left to check".
  // A cached answer still being checked again counts as not known yet, so the
  // soft approve gate fails closed on it rather than trusting a stale list.
  const itemsLoaded = itemsRead.data !== undefined && !itemsRead.error && !itemsRead.isValidating;
  const loadItems = () => itemsRead.mutate();

  const loadChecks = useCallback((producerId) => {
    const seq = (checksSeq.current[producerId] = (checksSeq.current[producerId] ?? 0) + 1);
    const isLatest = () => checksSeq.current[producerId] === seq;
    setChecksRead((cur) => ({ ...cur, [producerId]: "loading" }));
    api
      .get(`/admin/producers/${producerId}/review-checks`)
      .then((res) => {
        if (!isLatest()) return;
        const recorded = new Set(res.data.checks.map((c) => c.item_id));
        setChecked((cur) => ({ ...cur, [producerId]: recorded }));
        setChecksRead((cur) => ({ ...cur, [producerId]: "ok" }));
      })
      // Ticks already on screen stay visible, and the boxes stay locked.
      .catch(() => {
        if (isLatest()) setChecksRead((cur) => ({ ...cur, [producerId]: "failed" }));
      });
  }, []);

  // Expanding loads that producer's recorded ticks. Phase 1 cleared state on
  // collapse because it was ephemeral; now collapsing must NOT clear anything —
  // the ticks are server state, and dropping them locally would make a reopen
  // look like the checks never happened until the refetch lands.
  //
  // MEH-2175: the fetch used to sit INSIDE the `setOpenId` updater. A state
  // updater must be pure — React may call it more than once for a single
  // event, and StrictMode does exactly that in development, so every expand
  // issued two identical GETs.
  //
  // The decision reads a REF rather than the `openId` state, and that is the
  // load-bearing detail rather than a style choice. The obvious rewrite —
  // `if (openId === producerId)` over the state value — reintroduces the bug
  // it is meant to fix, in the opposite direction: two clicks batched into one
  // React tick both close over the SAME stale `openId`, so both take the open
  // branch and fire a request each. The functional updater the old code used
  // got that case right (its `prev` was current) and paid for it by having to
  // host the side effect. A ref is current AND writable outside the updater,
  // so it gives both: one request per expand under any number of updater
  // invocations, and correct collapse on a double click.
  const toggleOpen = useCallback((producerId) => {
    const isOpen = openIdRef.current === producerId;
    openIdRef.current = isOpen ? null : producerId;
    setOpenId(openIdRef.current);
    if (!isOpen) loadChecks(producerId);
  }, [loadChecks]);

  const toggleItem = useCallback(
    (producerId, itemId) => {
      // Optimistic: compute the next set, render it, then persist. The server
      // is the authority and its response replaces this, but an admin ticking
      // seven boxes should not wait for seven round-trips.
      const current = checked[producerId];
      if (!current || checksRead[producerId] !== "ok") return;
      const seq = (checksSeq.current[producerId] = (checksSeq.current[producerId] ?? 0) + 1);
      const isLatest = () => checksSeq.current[producerId] === seq;
      const next = toggleInSet(current, itemId);

      setChecked((cur) => ({ ...cur, [producerId]: next }));
      setSaving((cur) => ({ ...cur, [producerId]: true }));

      api
        .put(`/admin/producers/${producerId}/review-checks`, {
          item_ids: [...next],
        })
        // Only the newest tick's answer counts: an older one lacks the ticks
        // made since, and the next save would delete them.
        .then((res) => {
          if (!isLatest()) return;
          const recorded = new Set(res.data.checks.map((c) => c.item_id));
          setChecked((cur) => ({ ...cur, [producerId]: recorded }));
        })
        .catch(() => {
          if (!isLatest()) return;
          // Roll back to what the server last agreed to. Leaving the optimistic
          // tick on a failed save is the dangerous direction: the admin would
          // believe a check was recorded when nothing was written.
          setChecked((cur) => ({ ...cur, [producerId]: current }));
        })
        .finally(() =>
          setSaving((cur) => ({ ...cur, [producerId]: false })),
        );
    },
    [checked, checksRead],
  );

  const uncheckedCount = useCallback(
    // MEH-4467: count the items on today's list that have no tick. A tick
    // recorded for an item that was switched off since is not one of them, so
    // subtracting how many ticks there are hid the question.
    (producerId) => (items ?? []).filter((item) => !checked[producerId]?.has(item.id)).length,
    [checked, items],
  );

  // MEH-2175: `remaining <= 0` had TWO causes and the code read only one of
  // them. When the item fetch fails, `items` becomes `[]`, so `remaining`
  // is 0 — indistinguishable from "the admin ticked
  // everything", and the soft confirm was skipped entirely. A green with two
  // possible causes is not a signal, and this one leaned the unsafe way: the
  // one moment the admin knows least about the business is the moment the
  // dialog stopped appearing.
  //
  // So it fails CLOSED. Unknown means confirm, and `count: null` says the
  // count is unavailable rather than reporting a fabricated zero — the dialog
  // copy branches on it. The HARD gates (photo/licence 422 in admin.py) are
  // untouched and were never affected; this is the soft aid, restored.
  // MEH-2299: `opts` ({ withoutLicense }) rides along untouched, through the
  // soft confirm too — the override must not bypass the checklist, and the
  // checklist must not silently drop the override. A plain approve stays a
  // ONE-argument call: `approve(p, undefined)` is a different call shape, and
  // AdminReviewChecklist.test.jsx asserts the exact one.
  const callApprove = useCallback(
    (producer, opts) => (opts ? approve(producer, opts) : approve(producer)),
    [approve],
  );
  const attemptApprove = useCallback(
    (producer, opts) => {
      if (!itemsLoaded) {
        setApproveConfirm({ producer, opts, count: null });
        return;
      }
      const remaining = uncheckedCount(producer.id);
      if (remaining > 0) setApproveConfirm({ producer, opts, count: remaining });
      else callApprove(producer, opts);
    },
    [callApprove, itemsLoaded, uncheckedCount],
  );

  // Same impurity as `toggleOpen` above, found by the Bug Protocol sibling
  // grep rather than named in the ticket: `approve` was called from inside the
  // `setApproveConfirm` updater, so a StrictMode double-invoke fired the
  // approve request TWICE. Read the value, then write it — never both in one
  // updater.
  const confirmApprove = useCallback(() => {
    if (approveConfirm) callApprove(approveConfirm.producer, approveConfirm.opts);
    setApproveConfirm(null);
  }, [callApprove, approveConfirm]);

  const cancelApprove = useCallback(() => setApproveConfirm(null), []);

  return {
    openId,
    toggleOpen,
    items,
    itemsError,
    reloadItems: loadItems,
    checked,
    checksRead,
    loadChecks,
    toggleItem,
    saving,
    uncheckedCount,
    approveConfirm,
    attemptApprove,
    confirmApprove,
    cancelApprove,
  };
}
