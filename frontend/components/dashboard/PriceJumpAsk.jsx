// @ts-check
"use client";

/**
 * Module:   PriceJumpAsk
 * Purpose:  Before a price that is far from today's is saved, shows both and
 *           asks if it is right (MEH-4821): a slip of one digit would sell for
 *           a tenth of the price.
 * Does NOT: refuse a price or save one: the form waits for the answer. Nor
 *           decide what is far (lib/price-jump.js).
 * Related:  components/ProductsSection.jsx, ProductVariantsField.jsx;
 *           BulkPricePanel.jsx shows every new price by itself.
 * History:  MEH-4821 (creation, 01/01/2027)
 */
import { useState } from "react";
import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import { priceJumps } from "@/lib/price-jump";
import { formatPrice } from "@/lib/utils";

/** @typedef {import("@/lib/price-jump").PriceChange} PriceChange */

/** `sure` is null when no price is far, so an ordinary save goes on at once;
 * otherwise a promise of her answer. `ask` is the open question. */
export function usePriceJumpAsk() {
  const [ask, setAsk] = useState(/** @type {{ jumps: PriceChange[], answer: (yes: boolean) => void } | null} */ (null));
  /** @param {PriceChange[]} changes @returns {Promise<boolean> | null} */
  const sure = (changes) => {
    const jumps = priceJumps(changes);
    if (jumps.length === 0) return null;
    return new Promise((resolve) => {
      setAsk({ jumps, answer: (yes) => { setAsk(null); resolve(yes); } });
    });
  };
  return { sure, ask };
}

/** @param {{ ask: ReturnType<typeof usePriceJumpAsk>["ask"] }} props */
export default function PriceJumpAsk({ ask }) {
  const t = useTranslations("settings.products.price_jump");
  if (!ask) return null;
  const line = (/** @type {PriceChange} */ jump) =>
    t("change", { before: formatPrice(Number(jump.before)), after: formatPrice(Number(jump.after)) });
  const [first] = ask.jumps;
  const one = ask.jumps.length === 1;
  return (
    <Dialog onClose={() => ask.answer(false)} labelledBy="price-jump-title" size="sm" className="space-y-3">
      <p id="price-jump-title" className="font-medium text-base text-text">
        {one ? t("title_one", { change: line(first) }) : t("title_many")}
      </p>
      {one && first.name && <p className="text-sm text-fg-muted">{first.name}</p>}
      {!one && (
        <ul className="space-y-1 text-sm text-text">
          {ask.jumps.map((jump) => <li key={`${jump.name}-${jump.after}`}>{jump.name ? `${jump.name}: ` : ""}{line(jump)}</li>)}
        </ul>
      )}
      <ActionRow>
        <Button type="button" size="sm" variant="primary" data-testid="price-jump-yes" onClick={() => ask.answer(true)}>{t("yes")}</Button>
        <Button type="button" size="sm" variant="outlined" data-autofocus data-testid="price-jump-no" onClick={() => ask.answer(false)}>{t("no")}</Button>
      </ActionRow>
    </Dialog>
  );
}
