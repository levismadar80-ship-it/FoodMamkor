// @ts-check
"use client";

/**
 * Module:   ImportPreview
 * Purpose:  «ככה החנות שלכם תיראה» (MEH-297, Sapir 21/12): after the signup
 *           opener read a website or a menu, the owner sees the top of her
 *           business page and its product list as a customer would, instead
 *           of a form of fields. The page stays a draft: it goes live only
 *           after the manual review (MEH-297 decision 1), and each product
 *           waits for her approval on the dashboard.
 * Touches:  nothing; display only.
 * Does NOT: edit the values (the signup steps that follow show each field,
 *           and the dashboard review edits each product), or load images
 *           (text only until MEH-1184).
 * Related:  ./ImportOpener.jsx · lib/utils.js formatPrice.
 * History:  MEH-297 + MEH-3457 (creation, 21/12/2026).
 */

import ActionButton from "@/components/ui/ActionButton";
import { surfaceLook } from "@/components/ui/surface-look";
import { useTranslations } from "next-intl";
import { MapPin } from "@phosphor-icons/react";
import { formatPrice, formatPriceRange } from "@/lib/utils";
import { addressLine } from "@/lib/address-line";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";

const SHOWN = 8;
const DESCRIPTION_LINES = "line-clamp-4";

/** @param {any} row */
function rowPrice(row) {
  if (row.price_min == null) return null;
  return row.price_max != null ? formatPriceRange(row.price_min, row.price_max) : formatPrice(row.price_min);
}

/**
 * @param {{ scan: Record<string, any> | null, rows: any[], onBack: () => void, onContinue: () => void }} props
 */
export default function ImportPreview({ scan, rows, onBack, onContinue }) {
  const t = useTranslations("auth.register.producer.import");
  const place = scan ? addressLine(scan.address, scan.city) : "";
  const shown = rows.slice(0, SHOWN);
  return (
    <section data-testid="import-preview" className="space-y-4">
      <p className="text-sm font-semibold text-primary text-center">{t("preview_title")}</p>
      <article className={`${surfaceLook("white", "card", "green")} p-4 space-y-3`}>
        <Heading level={2} variant="editorial" data-testid="import-preview-name" className="text-pretty break-words">
          {scan?.name || t("preview_name_placeholder")}
        </Heading>
        {place && (
          <p className="flex items-center gap-1 text-sm text-fg-muted break-words">
            <MapPin size={14} aria-hidden="true" />{place}
          </p>
        )}
        {scan?.description && <p className={`text-sm text-text ${DESCRIPTION_LINES}`}>{scan.description}</p>}
        {rows.length > 0 && (
          <div className="pt-2 border-t border-primary/10">
            <p className="text-sm font-semibold text-text mb-2">{t("preview_products", { count: rows.length })}</p>
            <ul className="divide-y divide-primary/10" data-testid="import-preview-products">
              {shown.map((row, i) => (
                <li key={`${row.name}-${i}`} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 break-words text-text">{row.name}</span>
                  <span className="shrink-0 text-fg-muted tabular-nums">{rowPrice(row) ?? t("preview_no_price")}</span>
                </li>
              ))}
            </ul>
            {rows.length > SHOWN && (
              <p className="text-xs text-fg-muted mt-1">{t("preview_more", { count: rows.length - SHOWN })}</p>
            )}
          </div>
        )}
      </article>
      <p className="text-sm text-fg-muted">{t("preview_note")}</p>
      <ActionRow>
        <Button type="button" onClick={onContinue} data-testid="import-continue">{t("continue")}</Button>
        <ActionButton action="back" size="md" onClick={onBack}>{t("back")}</ActionButton>
      </ActionRow>
    </section>
  );
}
