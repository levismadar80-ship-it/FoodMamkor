// @ts-check
"use client";
/**
 * Module:   DiscountShare
 * Purpose:  Under a discount that applies now: a button that opens a ready
 *           message about it, with «שליחה בוואטסאפ» and «העתקת ההודעה» (to
 *           paste in Instagram or anywhere else).
 * Does NOT: send anything itself, write the text (lib/discount-share.js), or
 *           show for a page that customers can't open: the host passes no
 *           `page` then.
 * Related:  components/dashboard/ProductDiscountField.jsx (the host),
 *           components/ShareMessageActions.jsx (the two buttons).
 * History:  27/12/2026, refs MEH-4896 (creation).
 */

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import Box from "@/components/ui/Box";
import OpenCaret from "@/components/ui/OpenCaret";
import ShareMessageActions from "@/components/ShareMessageActions";
import { discountText } from "@/lib/discount-share";

/** @typedef {{ name: string, url: string }} SharePage the business's name and the public link to its page */

/** @param {{ product: any, page: SharePage }} props */
export default function DiscountShare({ product, page }) {
  const t = useTranslations("settings.products.discount.share");
  const tPrice = useTranslations("product_variants");
  const tUnit = useTranslations("price_unit");
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const box = useId();
  const text = discountText({ product, page, locale, t, tPrice, tUnit });
  if (!text) return null;
  return (
    <div className="space-y-2" data-testid="discount-share">
      <Button type="button" variant="text" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls={box} trailingIcon={<OpenCaret open={open} />} data-testid="discount-share-open">
        {t("open")}
      </Button>
      <div id={box} hidden={!open} className="space-y-2">
        <Box as="p" tone="cream" bare className="whitespace-pre-line [overflow-wrap:anywhere] p-3 text-sm text-text" data-testid="discount-share-text">{text}</Box>
        <ShareMessageActions text={text} testIdPrefix="discount-share" quiet />
      </div>
    </div>
  );
}
