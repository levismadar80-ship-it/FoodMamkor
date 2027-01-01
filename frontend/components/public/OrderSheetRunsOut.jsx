// @ts-check
"use client";

/**
 * Module:   OrderSheetRunsOut
 * Purpose:  MEH-4875: under the products, what happens if one of them runs
 *           out: one line that says the default, with «לשנות», and once
 *           opened three choices for the whole order. A choice that is not
 *           the default stays open, so it is always in view.
 * Does NOT: show for an order of one product, or one the owner adds (the
 *           caller decides); agree to a new price: that is still asked.
 * Related:  components/public/OrderSheet.jsx, lib/order-sheet.js (the request),
 *           components/dashboard/orders/RunsOutLine.jsx (the business's side)
 * History:  MEH-4875 (creation)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import PillChoice from "@/components/ui/PillChoice";
import Pressable from "@/components/ui/Pressable";
import { RUNS_OUT_CHOICES } from "@/lib/server-lists";

/** @typedef {"remove" | "replace" | "ask"} RunsOut */

/** @param {{ value: RunsOut, onChange: (value: RunsOut) => void }} props */
export default function OrderSheetRunsOut({ value, onChange }) {
  const t = useTranslations("producer.detail.order_sheet.runs_out");
  const tCommon = useTranslations("common");
  const [opened, setOpened] = useState(false);
  if (!opened && value === "remove") {
    return (
      <p className="text-sm text-fg-muted" data-testid="order-sheet-runs-out">
        {t("default")}{" "}
        <Pressable type="button" tapArea onClick={() => setOpened(true)} aria-label={t("change_label")} className="inline-flex min-h-touch items-center text-primary underline focus-ring" data-testid="order-sheet-runs-out-change">
          {tCommon("change")}
        </Pressable>
      </p>
    );
  }
  return (
    <div className="space-y-2" data-testid="order-sheet-runs-out">
      {/* «לשנות» is gone once tapped: focus goes to the picked choice. */}
      <PillChoice
        label={t("heading")}
        value={value}
        options={RUNS_OUT_CHOICES.map((choice) => ({ value: choice, label: t(choice) }))}
        onChange={(/** @type {any} */ choice) => { setOpened(true); onChange(choice); }}
        testId="order-sheet-runs-out-choice"
        focusAt={opened ? RUNS_OUT_CHOICES.indexOf(value) : -1}
      />
      <p className="text-sm text-fg-muted">{t("help")}</p>
    </div>
  );
}
