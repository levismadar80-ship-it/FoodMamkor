// @ts-check
"use client";

/**
 * Module:   OrderAddressFields
 * Purpose:  The street and, under it, one optional line with what a courier
 *           needs at the door (flat, floor, entry code, «leave it by the
 *           door»). Both are sent as the one delivery address (`fullAddress`),
 *           so every screen and email that shows the address shows them.
 *           A street with no number gets a reminder, never a refusal: many
 *           villages have no house numbers.
 * Does NOT: ask for the city or keep the address.
 * Related:  components/public/OrderSheet.jsx, CustomRequestSheet.jsx,
 *           lib/address-line.js, lib/nav-links.js (none of it but the street
 *           goes to Waze or Google)
 * History:  MEH-4467 (27/12/2026)
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";

import Input from "@/components/ui/Input";
import { ADDRESS_ROOM } from "@/lib/address-line";
import OptionalMark from "@/components/ui/OptionalMark";

// Not on the way to a button or a choice: the reminder would push it down
// between the press and the release, and the tap would miss.
/** @param {EventTarget | null} next */
const movesOn = (next) => !(next instanceof Element) || next.matches("textarea, input:not([type=radio], [type=checkbox])");

/**
 * @param {{
 *   address: string, details: string, testId: string,
 *   onAddress: (address: string) => void, onDetails: (details: string) => void,
 *   describedBy?: string, autoComplete?: string, parcel?: boolean, children?: import("react").ReactNode,
 * }} props children: what the caller says right under the street;
 *   autoComplete: «off» when the street is someone else's (a gift, MEH-4876);
 *   parcel: a post or courier company brings it, so «leave it by the door» is
 *   not offered
 */
export default function OrderAddressFields({ address, details, testId, onAddress, onDetails, describedBy, autoComplete = "street-address", parcel = false, children }) {
  const t = useTranslations("producer.detail.order_sheet");
  const [left, setLeft] = useState(false);
  const noNumberId = useId();
  const noNumber = left && Boolean(address.trim()) && !/\d/.test(address);
  return (
    <>
      <Input label={t("address")} required value={address} maxLength={ADDRESS_ROOM - details.length}
        onChange={(event) => onAddress(event.target.value)} onFocus={() => setLeft(false)} onBlur={(event) => setLeft(movesOn(event.relatedTarget))}
        autoComplete={autoComplete} autoCorrect="off" spellCheck={false} data-testid={testId}
        aria-describedby={[noNumber && noNumberId, describedBy].filter(Boolean).join(" ") || undefined} />
      {noNumber && <p id={noNumberId} role="status" className="text-sm text-text" data-testid={`${testId}-no-number`}>{t("address_no_number")}</p>}
      {children}
      <Input label={<>{t("address_details")} <OptionalMark /></>} value={details} maxLength={Math.max(0, ADDRESS_ROOM - address.length)}
        onChange={(event) => onDetails(event.target.value)} autoComplete="off" helperText={t(parcel ? "address_details_hint_parcel" : "address_details_hint")} data-testid={`${testId}-details`} />
    </>
  );
}
