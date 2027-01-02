// @ts-check
/**
 * Module:   ProductCopyNote
 * Purpose:  The line at the head of the add form when it starts from another
 *           product («שכפול»): from which one, and what else comes along. It
 *           also puts her in the name field, the first thing to change (the
 *           form opens under the list, far from the row she pressed).
 *           Renders nothing in a plain add.
 * Does NOT: copy anything (lib/product-form.js, backend services/product_copy.py).
 * Related:  components/ProductsSection.jsx · the same line on the events form,
 *           app/[locale]/producer/dashboard/events/new/page.js.
 * History:  MEH-4467 (creation; Sapir 30/12/2026).
 */
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { uiNames } from "@/components/ui/UiNames";

/** @param {{ product: Record<string, any> | null, nameId: string, sameUnit: boolean }} props */
export default function ProductCopyNote({ product, nameId, sameUnit }) {
  const t = useTranslations("settings.products");
  const copying = Boolean(product);
  useEffect(() => {
    if (!copying) return undefined;
    // After the ⋮ gives focus back to its button.
    const id = requestAnimationFrame(() => {
      const name = /** @type {HTMLInputElement | null} */ (document.getElementById(nameId));
      name?.focus({ preventScroll: true });
      name?.select();
      name?.closest("form")?.scrollIntoView?.({ block: "start" });
    });
    return () => cancelAnimationFrame(id);
  }, [copying, nameId]);
  if (!product) return null;
  return (
    <div className="text-sm text-text space-y-1" role="status" data-testid="duplicate-note">
      <p>{uiNames(t("copied_from", { name: product.name }))}</p>
      {(product.variants?.length > 0 || product.option_groups?.length > 0) && <p>{t(sameUnit ? "copied_options" : "copied_other_unit", { name: product.name })}</p>}
    </div>
  );
}
