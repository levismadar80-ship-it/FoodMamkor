// @ts-check
/**
 * Module:   use-product-copy
 * Purpose:  «שכפול» of a product, on the form's side: which product the add
 *           form was started from, and what was typed in it before, kept aside
 *           until the copy is closed.
 * Does NOT: say which values a copy starts with (lib/product-form.js) or send
 *           anything (components/ProductsSection.jsx).
 * Related:  components/dashboard/ProductCopyNote.jsx · backend
 *           app/services/product_copy.py (the options are copied there).
 * History:  MEH-4467 (creation).
 */
import { useState } from "react";
import { useLatestRef } from "@/lib/use-latest-ref";

/** @typedef {Record<string, any>} Values */

/** @param {{ products: Values[] | null, form: Values, setForm: (next: any) => void }} args */
export function useProductCopy({ products, form, setForm }) {
  const [copy, setCopy] = useState(/** @type {{ of: Values, draft: Values } | null} */ (null));
  // As it is now: she can edit it while its copy is open.
  const source = copy && (products?.find((p) => p.id === copy.of.id) ?? copy.of);
  // Bound to the form it was drawn for: a photo that lands after «שכפול» goes to the draft kept aside, never to the copy.
  const copyNow = useLatestRef(copy);
  const setAddForm = (/** @type {(f: Values) => Values} */ change) => {
    if (copyNow.current === copy) setForm(change);
    else if (!copy) setCopy((c) => c && { ...c, draft: change(c.draft) });
  };
  return {
    source,
    id: copy?.of.id,
    /** Another price unit leaves the options behind: their prices are of the old one. */
    sameUnit: (source?.price_unit || "unit") === form.price_unit,
    /** What an upload belongs to: this copy, or the plain add form. */
    uploadForm: copy ?? true,
    /** The create's third argument, or nothing. */
    request: copy ? [{ params: { copy_of: copy.of.id } }] : [],
    setAddForm,
    start: (/** @type {Values} */ product, /** @type {Values} */ values) => {
      setCopy({ of: product, draft: copy?.draft ?? form });
      setForm(values);
    },
    close: (/** @type {Values} */ left) => {
      setForm(copy?.draft ?? left);
      setCopy(null);
    },
  };
}
