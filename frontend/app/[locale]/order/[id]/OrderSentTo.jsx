// @ts-check
"use client";

/**
 * Module:   OrderSentTo
 * Purpose:  MEH-4859 — while a request waits for the business, the buyer sees
 *           the person it reached: the owner's photo and «הבקשה הגיעה ישירות
 *           אל {name}». The end of sending is the moment people remember
 *           (peak-end); a face and a name say a person, not a system, got it.
 * Touches:  nothing; the business arrives from useOrderBusiness (the page
 *           already holds its loader until that read answered, MEH-4111).
 * Does NOT: draw the business's own logo or name (the headline row above,
 *           OrderStatusClient.jsx), or show after the business answered.
 *           A photo with no contact name says «לבית העסק»: the business name
 *           is already on the line above (cold read, 26/12).
 *           With no contact name and no owner photo it draws nothing: the
 *           business name is already under the headline.
 * Related:  app/[locale]/producer/[id]/components/OwnerCard.jsx (the same
 *           photo on the business page); components/ui/Avatar.jsx.
 * History:  MEH-4859 (creation, Sapir 26/12, thread «Improve the site with
 *           user psychology»).
 */

import { useTranslations } from "next-intl";

import ImageWithFallback from "@/components/ImageWithFallback";
import { IMAGE_RATIOS } from "@/lib/cloudinary";
import { isolate } from "@/lib/bidi";

const PHOTO_PX = 40;

/**
 * @param {{
 *   status: string,
 *   business: { name?: string | null, contact_name?: string | null, owner_photo_url?: string | null } | null | undefined,
 * }} props
 */
export default function OrderSentTo({ status, business }) {
  const t = useTranslations("order_status");
  if (status !== "pending" || !business) return null;
  const person = business.contact_name?.trim() || null;
  const photo = business.owner_photo_url?.trim() || null;
  if (!person && !photo) return null;
  return (
    <div className="flex items-center gap-3" data-testid="order-sent-to">
      {photo && (
        <ImageWithFallback
          src={photo}
          alt=""
          aspectRatio={IMAGE_RATIOS.square}
          optimizeWidth={PHOTO_PX * 2}
          width={PHOTO_PX}
          height={PHOTO_PX}
          className="rounded-full object-cover shrink-0"
          style={{ width: PHOTO_PX, height: PHOTO_PX }}
          data-testid="order-sent-to-photo"
        />
      )}
      <p className="text-text">{person ? t("sent_to", { name: isolate(person) }) : t("sent_to_business")}</p>
    </div>
  );
}
