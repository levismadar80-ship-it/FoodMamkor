// @ts-check
"use client";

/**
 * Module:   BagCodesList
 * Purpose:  MEH-4461: today's surprise-bag codes on the order staff's orders
 *           screen, each with «נמסר». Staff may hand a bag over and nothing
 *           else (Sapir's card, 09/12/2026).
 * Touches:  POST /rescue/orders/{id}/handed.
 * Does NOT: show a buyer (MEH-1651), mark «לא הגיע» or paid (the owner's,
 *           components/dashboard/RescueTab.jsx), or load the codes: the page
 *           does (lib/owner-tool-items.js loadStaffToolItems).
 * Related:  components/group-buy/GroupBuyPickupList.jsx (the same row for a
 *           group buy's codes), ToolItemCard.jsx (its parent)
 * History:  MEH-4461 (creation)
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import RowList from "@/components/ui/RowList";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";

const RANK = /** @type {Record<string, number>} */ ({ reserved: 0, handed: 1, no_show: 2, cancelled: 3 });

/** @param {{ orders: any[] }} props  today's reservations of one bag */
export default function BagCodesList({ orders }) {
  // REUSES: rescue.dashboard.status — the owner's bag screen words.
  const tStatus = useTranslations("rescue.dashboard.status");
  const tSettings = useTranslations("group_buys.dashboard.settings");
  const [rows, setRows] = useState(orders);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const handOver = async (/** @type {any} */ row) => {
    setError("");
    setBusy(row.id);
    try {
      const res = await api.post(`/rescue/orders/${row.id}/handed`);
      setRows((all) => all.map((r) => (r.id === row.id ? { ...r, status: "handed", handed_at: res.data?.handed_at ?? r.handed_at } : r)));
    } catch (error_) {
      // REUSES: group_buys.dashboard.settings.failed — the generic «לא הצלחנו לשמור».
      setError(detailToMessage(error_.response?.data?.detail) || tSettings("failed"));
    } finally {
      setBusy("");
    }
  };

  const sorted = [...rows].sort((a, b) => (RANK[a.status] ?? 9) - (RANK[b.status] ?? 9));
  return (
    <div className="space-y-2" data-testid="bag-codes">
      {error && <InlineMessage>{error}</InlineMessage>}
      <RowList>
        {sorted.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-3 py-2" data-testid="bag-code-row">
            <span id={`bag-code-${row.id}`} className="font-mono text-base tabular-nums" dir="ltr">{row.pickup_code}</span>
            <span className="text-sm text-fg-muted tabular-nums" dir="ltr">×{row.qty}</span>
            <span className="ms-auto">
              {row.status === "reserved" ? (
                <Button size="sm" variant="primary" busy={busy === row.id} onClick={() => handOver(row)} aria-describedby={`bag-code-${row.id}`} data-testid="bag-code-handed">
                  {tStatus("handed")}
                </Button>
              ) : (
                <span className={`text-sm ${row.status === "handed" ? "text-primary" : "text-fg-muted"}`}>{tStatus(row.status)}</span>
              )}
            </span>
          </li>
        ))}
      </RowList>
    </div>
  );
}
