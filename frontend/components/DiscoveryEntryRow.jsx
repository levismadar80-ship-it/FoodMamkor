// @ts-check
"use client";
/**
 * Module:   DiscoveryEntryRow
 * Purpose:  The one «where and how» control of the discovery pages: the city
 *           (or «near me», or «בחרו עיר») and how the order arrives, in one
 *           row that opens the location dialog. The same component on the
 *           phone hero and on the desktop filter bar, so both widths show the
 *           same words and open the same dialog (MEH-3080, Sapir 15/12: the
 *           desktop bar said «עיר ומשלוח» and opened another panel).
 * Does NOT: hold the city or fulfilment state; the page passes both and the
 *           action.
 * Related:  app/[locale]/home/HomeHero.jsx · app/[locale]/home/HomeProducersGrid.jsx ·
 *           components/LocationModal.jsx
 */
import { CaretDown, MapPin } from "@phosphor-icons/react";
import { DeliveryIcon, PickupIcon } from "@/lib/fulfillment-icons";
import { useTranslations } from "next-intl";
import SavedCityPlace, { savedCityOffer } from "@/components/SavedCityOffer";
import Pressable from "@/components/ui/Pressable";
import { FILTER_TRIGGER_CLASS } from "@/components/ui/discovery-chip";
import { useCityLabel } from "@/lib/place-names-context";

/**
 * @param {{ city?: string|null, near?: boolean, loading?: boolean, fulfillment?: string,
 *   onPick: () => void, className?: string, testId?: string, showFulfillment?: boolean, chip?: boolean,
 *   savedCity?: import("@/components/SavedCityOffer").SavedCity }} props
 * savedCity: offered as «חיפה?» while no place is chosen; the tap applies it instead
 *   of opening the dialog, so the arrow that says «opens» is left out.
 * showFulfillment: false on pages with no delivery or pickup (events, group buys) and on
 *   pages whose own chips already show it (/producers, /map).
 */
const HOW_KEYS = new Map([["delivery", ["fulfillment_delivery"]], ["pickup", ["fulfillment_pickup"]], ["both", ["fulfillment_delivery", "fulfillment_pickup"]]]);
function howIcon(mode) {
  if (mode === "delivery") return <DeliveryIcon size={16} aria-hidden="true" />;
  if (mode === "pickup") return <PickupIcon size={16} aria-hidden="true" />;
  return null;
}

function placeKey({ loading, city, near }) {
  if (loading) return "searching";
  if (city) return null;
  return near ? "near_me" : "choose_locality";
}

// The phone hero's row: a full-width line, no box.
const ROW_CLASS = "focus-ring flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg px-1.5 text-start text-sm font-semibold text-text hover:bg-background-alt";
// In a discovery bar (`chip`): the same box as «סינון» and the category chips
// beside it, so the row reads as one set of controls (Sapir 15/12, «שיהיה יותר
// יפה ויתאים לעיצוב»; Airbnb's and Booking's filter rows: one height, one
// border, one radius): the shared discovery-chip classes.
const CHIP_CLASS = `focus-ring ${FILTER_TRIGGER_CLASS} max-w-full min-w-0 text-start`;

export default function DiscoveryEntryRow({ city = null, near = false, loading = false, fulfillment = "all", onPick, className = "", testId = "home-entry-location", showFulfillment = true, chip = false, savedCity }) {
  const tr = useTranslations("home.location");
  const cityLabel = useCityLabel();
  const tSaved = useTranslations("modals.location");
  const key = placeKey({ loading, city, near });
  const place = key ? tr(key) : cityLabel(city);
  const { offered, pending } = savedCityOffer(savedCity, loading || city || near);
  const offeredName = offered ? cityLabel(offered) : null;
  // «משלוח או איסוף» is the default and says nothing the page does not
  // already say (home's subtitle, the delivery chips): only a chosen mode is
  // shown (MEH-3080 review 15/12: the default read as a second delivery control).
  const howKeys = HOW_KEYS.get(fulfillment);
  const how = howKeys ? howKeys.map((msgKey) => tr(msgKey)).join(" + ") : null;
  const showHow = showFulfillment && Boolean(how);
  // The button's name says what it opens, then the current value, so a
  // screen reader after a pick hears more than a bare city name.
  const action = tr(showFulfillment ? "fulfillment_and_area" : "choose_locality");
  const label = [action, place === action ? null : place, showHow ? how : null].filter(Boolean).join(" · ");
  return (
    <Pressable type="button" data-testid={testId} aria-haspopup={offered ? undefined : "dialog"}
      aria-label={offered ? tSaved("use_saved_city", { city: offeredName }) : label}
      onClick={() => (offered ? savedCity?.onPick(offered) : onPick())}
      className={`${chip ? CHIP_CLASS : ROW_CLASS} ${className}`}>
      <MapPin size={16} aria-hidden="true" className="shrink-0 text-primary" />
      <span className="flex min-w-0 items-center gap-1.5">
        <SavedCityPlace place={place || ""} offered={offeredName} pending={pending} />
        {!offered && <span className="shrink-0" data-saved-city-off={pending ? "" : undefined}><CaretDown size={12} aria-hidden="true" className="text-primary" /></span>}
      </span>
      {showHow && <span data-testid="home-entry-fulfillment-summary" className="ms-auto inline-flex shrink-0 items-center gap-1.5 font-medium text-fg-muted">
        {howIcon(fulfillment)}
        {how}
      </span>}
    </Pressable>
  );
}
