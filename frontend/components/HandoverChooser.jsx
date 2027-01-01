// @ts-check
"use client";

/**
 * Module:   HandoverChooser
 * Purpose:  «איסוף או משלוח?» — for a business whose contact button opens
 *           WhatsApp and that has two or more pickup points or delivery zones,
 *           the buyer picks one before WhatsApp opens, and the ready message
 *           names the point (or zone) and its next date. One option → no
 *           choice, the message already names it. None → the plain greeting.
 * Touches:  nothing on the server: options come from the business payload
 *           (lib/handover-options.js), the buyer's city from localStorage
 *           (lib/use-user-city.js).
 * Does NOT: place an order (site orders are OrderBar / the order sheet), track
 *           the click (the button that opens it does, once), or apply to any
 *           channel other than WhatsApp (a phone call has no message).
 * Related:  components/PrimaryContactButton.jsx and
 *           app/[locale]/producer/[id]/components/StickyContactBar.jsx (the two
 *           WhatsApp buttons that open it), components/NextDeliveryLine.jsx
 *           (`useNextDateText`, the same date on the page).
 * History:  delivery days and pickup points, stage 1 (02/12/2026; placement
 *           and copy decided by Claude on Sapir's standing approval, after a
 *           cold-read test).
 */

import { useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { CaretLeft } from "@phosphor-icons/react";
import { DeliveryIcon, PickupIcon } from "@/lib/fulfillment-icons";
import Dialog from "@/components/ui/Dialog";
import Pressable from "@/components/ui/Pressable";
import Button from "@/components/ui/Button";
import WindowHead from "@/components/ui/WindowHead";
import { handoverOptions } from "@/lib/handover-options";
// eslint-disable-next-line structural/saved-city-render -- only inside the WhatsApp message; the rows and their count do not read it (handoverOptions.test.js)
import { useUserCityInRender } from "@/lib/use-user-city";
import { useNow } from "@/lib/use-israel-today";
import { getPrimaryContactHref, isWhatsAppPrimary } from "@/lib/contact-method";
import { useNextDateText } from "@/components/NextDeliveryLine";
import { waGreeting } from "@/lib/wa-greeting";
import { isolate } from "@/lib/bidi"; // MEH-3978
import { useCityLabel } from "@/lib/place-names-context";

/** @typedef {import("@/lib/handover-options").HandoverOption} HandoverOption */

/**
 * The WhatsApp line an option adds under the greeting.
 * @param {(key: string, values?: Record<string, string>) => string} t handover_choice translator
 * @param {HandoverOption} option
 * @param {string | null} date
 */
function handoverLine(t, option, date) {
  const values = { place: isolate(option.place), date: date || "" };
  return t(date ? LINE_KEYS[lineKind(option)][1] : LINE_KEYS[lineKind(option)][0], values);
}

/** [undated, dated] message key per kind of option, spelled out so each key has a reader. */
const LINE_KEYS = {
  pickup: ["wa_pickup", "wa_pickup_dated"],
  pickup_plain: ["wa_pickup_plain", "wa_pickup_plain_dated"],
  zone: ["wa_delivery_zone", "wa_delivery_zone_dated"],
  city: ["wa_delivery_city", "wa_delivery_city_dated"],
  delivery: ["wa_delivery", "wa_delivery_dated"],
};

/**
 * @param {HandoverOption} option
 * @returns {keyof typeof LINE_KEYS}
 */
function lineKind(option) {
  if (option.kind === "pickup") return option.place ? "pickup" : "pickup_plain";
  if (option.placeKind === "zone" || option.placeKind === "city") return option.placeKind;
  return "delivery";
}

/**
 * The dialog's title says what is actually on offer: both kinds, pickup
 * only, or delivery only.
 * @param {HandoverOption[]} options
 */
function titleKey(options) {
  const kinds = new Set(options.map((o) => o.kind));
  if (kinds.size > 1) return "title_both";
  return kinds.has("pickup") ? "title_pickup" : "title_delivery";
}

/**
 * The options. "Now" comes from useNow (the render time on the server and
 * while hydrating, the clock after), so the first browser frame matches the
 * server's. Only for a business whose button opens WhatsApp.
 * @param {any} producer
 * @param {boolean} enabled
 * @returns {HandoverOption[]}
 */
function useHandoverOptions(producer, enabled) {
  const city = useUserCityInRender();
  const now = useNow();
  return useMemo(
    () => (enabled && isWhatsAppPrimary(producer) ? handoverOptions(producer, { city, now }) : []),
    [producer, city, now, enabled],
  );
}

/**
 * The WhatsApp href with the option's line under the greeting.
 * @param {any} producer
 * @param {string} greeting
 * @param {string} line
 */
function hrefWith(producer, greeting, line) {
  return getPrimaryContactHref(producer, line ? `${greeting}\n${line}` : greeting);
}

/**
 * The contact button's WhatsApp handling, in one hook: `href` already names
 * the only option when there is one; `needsChoice` says the click opens the
 * dialog instead; `dialog` is the element to render beside the button.
 * @param {any} producer
 * @returns {{ href: string | null, needsChoice: boolean, open: () => void, dialog: any }}
 */
export function useHandoverChoice(producer, enabled = true) {
  const tRoot = useTranslations();
  const t = useTranslations("handover_choice");
  const dateText = useNextDateText();
  const options = useHandoverOptions(producer, enabled);
  const [open, setOpen] = useState(false);
  const greeting = waGreeting(tRoot, producer);
  /** @param {HandoverOption} o */
  const lineOf = (o) => handoverLine(t, o, o.next ? dateText(o.next) : null);
  const href = options.length === 1 ? hrefWith(producer, greeting, lineOf(options[0])) : getPrimaryContactHref(producer, greeting);
  // Portalled to <body>: the sticky bar that opens it is a transformed,
  // pointer-events-none layer, which would trap a fixed overlay (rtl.md
  // «Modal overlays are portalled to <body>»).
  const dialog = options.length >= 2 && open ? createPortal(
    <HandoverDialog
      options={options}
      onClose={() => setOpen(false)}
      hrefOf={(o) => (o ? hrefWith(producer, greeting, lineOf(o)) : getPrimaryContactHref(producer, greeting))}
      dateOf={(o) => (o.next ? dateText(o.next) : null)}
    />,
    document.body,
  ) : null;
  return { href, needsChoice: options.length >= 2, open: () => setOpen(true), dialog };
}

/**
 * @param {{ options: HandoverOption[], onClose: () => void,
 *   hrefOf: (o: HandoverOption | null) => string | null,
 *   dateOf: (o: HandoverOption) => string | null }} props
 */
function HandoverDialog({ options, onClose, hrefOf, dateOf }) {
  const t = useTranslations("handover_choice");
  const tSheet = useTranslations("producer.detail.order_sheet");
  const titleId = useId();
  const title = titleKey(options);
  /** @param {HandoverOption | null} o */
  const go = (o) => {
    const href = hrefOf(o);
    onClose();
    if (href) window.location.assign(href);
  };
  return (
    <Dialog onClose={onClose} labelledBy={titleId} size="sm" testId="handover-dialog">
      <WindowHead id={titleId} title={t(title)} onClose={onClose} closeLabel={tSheet("close")} className="mb-3">
        {t("sub")}
      </WindowHead>
      {/* Rows with lines, not green buttons: each one is a choice in a list,
          and none is louder than the other (Sapir 1/1/2027, MEH-4821). */}
      <ul className="max-h-[55vh] overflow-y-auto border-y border-border divide-y divide-border">
        {options.map((o) => (
          <li key={o.key}>
            <OptionRow option={o} date={dateOf(o)} bare={title !== "title_both"} onPick={() => go(o)} />
          </li>
        ))}
      </ul>
      <div className="mt-3 text-center">
        <Button variant="text" size="sm" onClick={() => go(null)} data-testid="handover-skip">
          {t("skip")}
        </Button>
      </div>
    </Dialog>
  );
}

/** `bare`: every option is of one kind and the title says which, so a row is the place alone.
 * @param {{ option: HandoverOption, date: string | null, bare: boolean, onPick: () => void }} props */
function OptionRow({ option, date, bare, onPick }) {
  const t = useTranslations("handover_choice");
  const tSheet = useTranslations("producer.detail.order_sheet");
  const cityLabel = useCityLabel();
  const Icon = option.kind === "pickup" ? PickupIcon : DeliveryIcon;
  const place = { place: cityLabel(option.place || "") };
  const name =
    bare && place.place
      ? place.place
      : option.kind === "pickup"
      ? option.place ? t("pickup", place) : tSheet("pickup")
      : option.placeKind === "zone"
        ? t("delivery_zone", place)
        : option.placeKind === "city"
          ? t("delivery_city", place)
          : tSheet("delivery");
  return (
    <Pressable
      type="button"
      onClick={onPick}
      className="flex min-h-touch w-full items-center gap-3 py-3 text-start hover:bg-background focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      data-testid="handover-option"
    >
      <Icon size={20} className="shrink-0 text-primary" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-text">{name}</span>
        {date && <span className="text-sm text-fg-muted">{date}</span>}
      </span>
      <CaretLeft size={18} className="shrink-0 text-fg-muted ltr:-scale-x-100" aria-hidden="true" />
    </Pressable>
  );
}
