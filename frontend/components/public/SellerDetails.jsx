// @ts-check
"use client";
/**
 * Module:   SellerDetails
 * Purpose:  «מהמקור לא המוכרת ולא צד לעסקה» in view, and «פרטי המוכר» that
 *           opens the seller's name, business number, city and the address the
 *           owner typed for this (if any), with one line
 *           on why the law asks for them (Consumer Protection Law §14ג).
 *           The number is not in the visible text until she opens it.
 * Does NOT: know where the details come from: the owner's own order screens
 *           and the buyer's order page pass them, a sale passes `load`, which
 *           runs on the first opening. Never on the public business page.
 * Related:  components/public/OrderSheet.jsx (before the order) ·
 *           app/[locale]/order/[id]/OrderStatusClient.jsx (after it) ·
 *           components/public/NotAPartyLine.jsx and
 *           app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx (with `load`) ·
 *           lib/seller-details.js · components/ui/ShowMore.jsx (the toggle).
 * History:  MEH-4008 (creation; was the always-open `seller_line`, MEH-3216) ·
 *           MEH-4467 (group buys, rescue bags, paid sign-ups).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Storefront } from "@phosphor-icons/react";
import { TicketWindowAction } from "@/components/business/EntityTicket";
import { SkeletonRows } from "@/components/Skeleton";
import DisclosureRow from "@/components/ui/DisclosureRow";
import ListLoadError from "@/components/ui/ListLoadError";
import ShowMore from "@/components/ui/ShowMore";
import SourceLink from "@/components/ui/SourceLink";
import { addressLine, endsInCity } from "@/lib/address-line";
import { REMOTE_SALE_LAW_URL } from "@/lib/outside-sources";
import { useCityLabel } from "@/lib/place-names-context";

/** @typedef {{ name: string, number?: string | null, city?: string | null, address?: string | null }} Seller */

/**
 * @param {Partial<Seller> & { load?: (() => Promise<Seller>) | null, intro?: import("react").ReactNode, className?: string, testId?: string, label?: string, children?: import("react").ReactNode, rowIcon?: import("react").ReactNode }} props
 *   number: empty → «עוד לא הוזן» (the owner's own order screens only).
 *   load: reads the details on the first opening. A number missing there is
 *   simply left out: the shopper is told only what we know.
 *   label: the words of the toggle, when more than the seller is behind it.
 *   rowIcon: a row of a card's list with this icon, always from `number`
 *   and never `load` (the order page).
 *   intro: the sentence before the link; `null` when it already stands nearby.
 */
export default function SellerDetails({ name = "", number, city, address, load = null, intro, className, testId = "order-sheet-seller", label, children = null, rowIcon = null }) {
  const t = useTranslations("directory.seller");
  const [open, setOpen] = useState(false);
  const loading = useSellerPanel(load, testId);
  const panelId = useId();
  const sentence = intro === undefined ? t("not_a_party") : intro;
  const panel = load ? loading.panel : <SellerLines seller={{ name, number, city, address }} preview testId={testId} />;
  const toggle = () => {
    if (!open) loading.start();
    setOpen((v) => !v);
  };

  if (rowIcon) {
    return (
      <DisclosureRow look="row" icon={rowIcon} label={label ?? t("link")} testId={testId} className={className}>
        {panel}
        {children}
      </DisclosureRow>
    );
  }
  return (
    <div data-testid={testId} className={className}>
      {/* The toggle stands under the sentence: beside its last words, its tap
          height opened a gap between the sentence's own two lines. */}
      {sentence ? <p>{sentence}</p> : null}
      <ShowMore
        size="inline"
        label={label ?? t("link")}
        expanded={open}
        onClick={toggle}
        aria-controls={panelId}
        data-testid={`${testId}-toggle`}
      />
      <div id={panelId} hidden={!open} className="mt-1 space-y-1" data-testid={`${testId}-details`}>
        {panel}
        {children}
      </div>
    </div>
  );
}

/**
 * The seller's details read on the first opening: what to draw, and `start`.
 * @param {(() => Promise<Seller>) | null} load @param {string} testId
 */
function useSellerPanel(load, testId) {
  const t = useTranslations("directory.seller");
  const tA11y = useTranslations("a11y");
  const [loaded, setLoaded] = useState(/** @type {Seller | null} */ (null));
  const [failed, setFailed] = useState(false);
  const read = async () => {
    if (!load) return;
    try {
      setLoaded(await load());
      setFailed(false);
    } catch {
      // Shown in the panel with «נסו שוב»; the sale itself does not depend on it.
      setFailed(true);
    }
  };
  const start = () => {
    if (!loaded && !failed) read();
  };
  let panel = <SkeletonRows lines={2} label={tA11y("loading")} testId={`${testId}-loading`} />;
  if (loaded) panel = <SellerLines seller={loaded} testId={testId} />;
  else if (failed) panel = <ListLoadError inline message={t("failed")} onRetry={read} testId={`${testId}-error`} />;
  return { panel, start };
}

/**
 * The same details behind a small action of the ticket card, in a window.
 * @param {{ load: () => Promise<Seller>, testId: string }} props
 */
export function SellerAction({ load, testId }) {
  const t = useTranslations("directory.seller");
  const { panel, start } = useSellerPanel(load, testId);
  return (
    <TicketWindowAction icon={Storefront} label={t("link")} onOpen={start} testId={testId}>
      <div className="space-y-2 text-sm text-text" data-testid={`${testId}-details`}>{panel}</div>
    </TicketWindowAction>
  );
}

/** @param {{ seller: Seller, preview?: boolean, testId: string }} props */
function SellerLines({ seller: { name, number, city, address }, preview = false, testId }) {
  const t = useTranslations("directory.seller");
  const cityLabel = useCityLabel();
  const town = cityLabel(city?.trim());
  const where = address && endsInCity(address, city) ? address : addressLine(address, town);
  const facts = [t("name", { name })];
  if (number) facts.push(t("number", { number }));
  else if (preview) facts.push(t("no_number_yet"));
  if (where) facts.push(where);
  return (
    <>
      <ul>
        {facts.map((fact) => <li key={fact}>{fact}</li>)}
      </ul>
      {number || preview ? (
        <>
          <p>{t("law")}</p>
          <p>
            <SourceLink href={REMOTE_SALE_LAW_URL} className="tap-area" testId={`${testId}-law-source`}>
              {t("law_source")}
            </SourceLink>
          </p>
        </>
      ) : null}
    </>
  );
}
