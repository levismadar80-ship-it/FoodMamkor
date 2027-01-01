// @ts-check
"use client";
/**
 * Module:   AlcoholWarning
 * Purpose:  The warning the law asks for beside an alcoholic drink, word for
 *           word, in a frame: once above a business's product list and once in
 *           the drink's own window. One box per text, so a list with wine and
 *           arak shows both.
 * Does NOT: say who may buy (the age line of the order cart does), or let a
 *           business reword it. Renders nothing when no product is a drink.
 * Related:  backend/app/alcohol_names.py (who is marked) ·
 *           תקנות הגבלת הפרסומת והשיווק של משקאות אלכוהוליים (סימון אזהרה),
 *           תשע"ג-2013: reg. 2 the texts, reg. 3 at least 18px, a frame in the
 *           colour of the letters, contrast to the background.
 * History:  MEH-3218 (creation).
 */
import { useTranslations } from "next-intl";

const KEY = "producer.detail.sections.products.alcohol_warning";

/** @param {{ products: Array<{ contains_alcohol?: boolean, alcohol_strong?: boolean }>, className?: string }} props */
export default function AlcoholWarning({ products, className = "" }) {
  const t = useTranslations();
  const drinks = products.filter((p) => p.contains_alcohol);
  const texts = [
    drinks.some((p) => !p.alcohol_strong) && "mild",
    drinks.some((p) => p.alcohol_strong) && "strong",
  ].filter(Boolean);
  if (texts.length === 0) return null;
  return (
    <div className={`space-y-2 ${className}`} data-testid="alcohol-warning">
      {texts.map((text) => (
        // DO NOT make it smaller or greyer: 18px, full contrast and the frame are the law's (reg. 3).
        <p key={String(text)} className="border-2 border-text bg-surface px-3 py-2 text-center text-lg font-medium leading-snug text-text">
          {t(`${KEY}.${text}`)}
        </p>
      ))}
    </div>
  );
}
