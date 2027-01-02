// @ts-check
"use client";
/**
 * Module:   ProductStampLine
 * Purpose:  «כשרות: X» on a packed product (MEH-4254, Sapir's
 *           option ב 04/12): one grey line in the product row, and in the
 *           product sheet the same line with the photo of the stamp (tap →
 *           full size) and «לפי צילום מבית העסק. הפרטים המדויקים מופיעים על האריזה».
 * Does NOT: say «כשר», draw a badge, or feed the «כשרות מאומתת» filter — a
 *           quote of the package, not the business's kashrut (ADR-022; חוק
 *           איסור הונאה בכשרות ס׳ 4(א), תקנה 5(ב)). Renders nothing unless the
 *           API sent `packaging_stamp`, which it does only once admin approved.
 * Related:  backend/app/schemas/packaging_stamp.py (public_packaging_stamp) ·
 *           app/[locale]/producer/[id]/components/ProducerSections.jsx (row) ·
 *           components/public/ProductSheet.jsx (sheet).
 * History:  MEH-4254 (creation); 01/01/2027 worded like the big chains
 *           («כשרות: X» + «הפרטים המדויקים… על האריזה»), Sapir.
 */

import { surfaceLook } from "@/components/ui/surface-look";
import { useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import IconButton from "@/components/ui/IconButton";
import Lightbox from "@/components/LazyLightbox";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190

const FACTS = "producer.detail.sections.products.facts";

/**
 * @param {{ product: { packaging_stamp?: { supervisor: string, stamp_url: string } | null, [key: string]: any },
 *   variant: "row" | "sheet" }} props
 */
export default function ProductStampLine({ product, variant }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const stamp = product.packaging_stamp;
  if (!stamp?.supervisor || !stamp?.stamp_url) return null;
  const line = t(`${FACTS}.packaging_stamp`, { supervisor: stamp.supervisor });

  if (variant === "row") {
    return (
      <p className="mt-0.5 text-xs text-fg-muted" data-testid="product-row-stamp">
        {line}
      </p>
    );
  }

  const alt = t(`${FACTS}.packaging_stamp_photo_alt`);
  return (
    <div className="flex items-center gap-3" data-testid="product-sheet-stamp">
      <IconButton
        label={alt}
        onClick={() => setOpen(true)}
        data-testid="product-sheet-stamp-photo"
        className={`relative size-touch shrink-0 overflow-hidden focus-ring ${surfaceLook("line", "field")}`}
      >
        <Image src={optimizeCloudinary(stamp.stamp_url, { width: 320 })} alt="" fill className="object-cover" sizes="44px" />
      </IconButton>
      <div className="min-w-0">
        <p className="text-sm text-text">{line}</p>
        <p className="text-xs text-fg-muted">{t(`${FACTS}.packaging_stamp_source`)}</p>
      </div>
      {open && <Lightbox images={[stamp.stamp_url]} startIndex={0} onClose={() => setOpen(false)} />}
    </div>
  );
}
