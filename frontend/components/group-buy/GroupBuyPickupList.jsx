// @ts-check
"use client";

/**
 * Module:   GroupBuyPickupList
 * Purpose:  MEH-3735 — on the owner's card of a group buy that reached its
 *           goal: each participant's pickup code and quantity, and after the
 *           pickup ended a «נמסר» / «לא הגיע» per code. A no-show mails her;
 *           two in 30 days block her from joining (server side).
 * Does NOT: show a name, email or phone — the business sees codes, and the
 *           note a member chose to write (MEH-4467), only
 *           (MEH-1651), like the rescue dashboard. The rules live in
 *           backend/app/services/group_buy_no_show.py.
 * Related:  app/[locale]/producer/dashboard/rescue/ (the same marks for bags)
 * History:  MEH-3735 (creation); MEH-4461 (allowNoShow: order staff hand over only)
 */
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";
import { formatPrice } from "@/lib/utils";
import { isolate } from "@/lib/bidi";
import Button from "@/components/ui/Button";
import ListLoadError from "@/components/ui/ListLoadError";
import { SkeletonBlock } from "@/components/Skeleton";
import InlineMessage from "@/components/ui/InlineMessage";
import OpenCaret from "@/components/ui/OpenCaret";
import api from "@/lib/api";
import { GroupBuyPickupsSchema } from "@/lib/api-responses";
import { useAskFirst } from "@/components/ui/use-ask-first";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";

// Why the buttons are not shown, per the server's mark_state ("open" shows them).
/** @type {Record<string, string>} */
const HINT_BY_STATE = { wait: "after_pickup", no_window: "no_window", closed: "closed" };

/**
 * @param {{ gb: { id: string }, allowNoShow?: boolean, defaultOpen?: boolean }} props
 * allowNoShow: false for order staff, who hand over only (MEH-4461).
 * defaultOpen: the codes show (and load) at once — the staff view, where the
 * codes are the whole card (MEH-4461).
 */
export default function GroupBuyPickupList({ gb, allowNoShow = true, defaultOpen = false }) {
  const t = useTranslations("group_buys.dashboard.pickups");
  const tSettings = useTranslations("group_buys.dashboard.settings");
  // REUSES: rescue.dashboard.status — the same «נמסר» / «לא הגיע» words as rescue bags.
  const tStatus = useTranslations("rescue.dashboard.status");
  const tAsk = useTranslations("ask_first");
  const tOrder = useTranslations("order_status"); // one «הערה: …» with the orders and the sign-ups
  const { ask, question } = useAskFirst();
  const [open, setOpen] = useState(defaultOpen);
  const [data, setData] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  // The request alone, no state: the mount effect and load() share it.
  const fetchPickups = useCallback(async () => {
    const r = await api.get(`/producers/me/group-buys/${gb.id}/pickups`);
    const parsed = GroupBuyPickupsSchema.safeParse(r.data);
    if (!parsed.success) throw new Error("bad pickups payload");
    return parsed.data;
  }, [gb.id]);

  const failMessage = useCallback(
    (/** @type {any} */ error_) => detailToMessage(error_.response?.data?.detail) || tSettings("failed"),
    [tSettings],
  );

  const load = useCallback(async (keepError = false) => {
    if (!keepError) setError("");
    try {
      setData(await fetchPickups());
    } catch (error_) {
      setError(failMessage(error_));
    }
  }, [fetchPickups, failMessage]);

  // defaultOpen: load once on mount, as a tap on the toggle would. State is
  // set only from the request's callbacks, and not after unmount.
  useEffect(() => {
    if (!defaultOpen) return;
    let alive = true;
    fetchPickups().then(
      (next) => { if (alive) setData(next); },
      (error_) => { if (alive) setError(failMessage(error_)); },
    );
    return () => { alive = false; };
  }, [defaultOpen, fetchPickups, failMessage]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !data) load(false);
  };

  const markAs = async (/** @type {string} */ commitId, /** @type {"handed" | "no-show"} */ kind) => {
    setError("");
    setBusy(commitId);
    try {
      await (kind === "handed"
        ? api.post(`/group-buys/${gb.id}/commits/${commitId}/handed`)
        : api.post(`/group-buys/${gb.id}/commits/${commitId}/no-show`));
      await load();
    } catch (error_) {
      // «לא הגיע» was asked in a dialog, so the list may be scrolled away: a toast.
      (kind === "no-show" ? showToast.error : setError)(failMessage(error_));
      // Another tab may have marked it already: show what the server holds.
      await load(true);
    } finally {
      setBusy("");
    }
  };

  return (
    <div className="mt-4 pt-4 border-t border-border" data-testid="group-buy-pickups">
      <Button
        variant="text"
        size="sm"
        onClick={toggle}
        aria-expanded={open}
        trailingIcon={<OpenCaret open={open} />}
        // The text lines up with the card's other lines, as «הגדרות הצטרפות» under it does.
        className="!px-0"
        data-testid="group-buy-pickups-toggle"
      >
        {t("title")}
        <CaretDown aria-hidden="true" size={16} className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </Button>
      {open && (
        <div className="mt-2 space-y-2">
          {error && (data
            ? <InlineMessage>{error}</InlineMessage>
            : <ListLoadError inline message={error} onRetry={() => load(false)} testId="group-buy-pickups-load-error" />)}
          {!error && !data && <SkeletonBlock as="div" watch className="h-5 w-40 rounded" aria-busy="true" data-testid="group-buy-pickups-loading" />}
          {data && HINT_BY_STATE[data.mark_state] && (
            <p className="text-xs text-fg-muted" data-testid="group-buy-pickups-wait">{t(HINT_BY_STATE[data.mark_state])}</p>
          )}
          {data && data.pickups.length > 0 && (
            <ul className="divide-y divide-border">
              {data.pickups.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 py-2" data-testid="group-buy-pickup-row">
                  <span id={`gb-code-${p.id}`} className="font-mono text-base tabular-nums" dir="ltr">{p.pickup_code || "—"}</span>
                  <span className="text-sm text-fg-muted tabular-nums" dir="ltr">×{p.quantity}</span>
                  {/* MEH-4446: what one unit of this order costs, once the price is final. */}
                  {p.unit_price !== null && p.unit_price !== undefined && (
                    <span className="text-sm text-fg-muted" data-testid="group-buy-pickup-unit-price">
                      {t("unit_price", { price: formatPrice(Number(p.unit_price)) })}
                    </span>
                  )}
                  <span className="ms-auto flex gap-2">
                    {p.handed_at && <span className="text-sm text-primary">{tStatus("handed")}</span>}
                    {p.no_show_at && <span className="text-sm text-danger-700">{tStatus("no_show")}</span>}
                    {data.can_mark && !p.handed_at && !p.no_show_at && (
                      <>
                        <Button size="sm" variant="primary" busy={busy === p.id} onClick={() => markAs(p.id, "handed")} aria-describedby={`gb-code-${p.id}`} data-testid="group-buy-pickup-handed">
                          {tStatus("handed")}
                        </Button>
                        {allowNoShow && (
                          <Button size="sm" variant="outlined" busy={busy === p.id} onClick={() => ask({ title: tAsk("no_show.title"), body: tAsk("no_show.body_group"), confirm: tAsk("no_show.confirm"), run: () => markAs(p.id, "no-show") })} aria-describedby={`gb-code-${p.id}`} data-testid="group-buy-pickup-no-show">
                            {tStatus("no_show")}
                          </Button>
                        )}
                      </>
                    )}
                  </span>
                  {/* MEH-4467: what she wrote to the business, on a line of its own. */}
                  {p.note && (
                    <p className="w-full whitespace-pre-line text-sm text-text [overflow-wrap:anywhere]" data-testid="group-buy-pickup-note">
                      {tOrder("line_note", { note: isolate(p.note) })}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {question}
    </div>
  );
}
