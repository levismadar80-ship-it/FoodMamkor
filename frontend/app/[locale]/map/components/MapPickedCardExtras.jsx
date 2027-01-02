// @ts-check
"use client";

/**
 * Module:   MapPickedCardExtras
 * Purpose:  MEH-4622 (Sapir 11/12) — what helps decide from the picked card
 *           itself, without opening the business page: whether the shop is
 *           open now, the offers running right now (an open group buy, an
 *           upcoming event, the business's own offer), a button for the
 *           business's own main contact channel, and the heart that saves
 *           the business.
 * Does NOT: render the business card (MapProducerCard.jsx, central, untouched:
 *           its rating row already shows ★ X.X (N) from 3 reviews), the
 *           surprise bag (MapRescueRow.jsx has its own row), or the nav links
 *           (MapPickupPointPanel.jsx). Does not fetch: every field rides the
 *           list the map already loads.
 * Layout:   Sapir 20/12 («יותר מידי כפתורים», the heart floating alone):
 *           the status and offers stay here as text; the contact button and
 *           the heart are MapPickedCardActions, rendered inside the panel's
 *           one action row next to Waze / Google Maps, all one round style.
 * States:   each part renders on its own data and nothing at all without it:
 *           no readable hours → no status; no offer → no tags; a chosen
 *           channel with no link → no contact button (never WhatsApp in its
 *           place, Sapir 21/12). The heart
 *           is always there (a guest tap opens the login prompt, like the
 *           business page), except for the business's own owner.
 * Amends:   MEH-1243 kept contact off the map ("contact happens on the
 *           profile"). Sapir's 11/12 decision brings ONE contact button here;
 *           Sapir 21/12 widened it from WhatsApp / phone to whichever channel
 *           the business chose as its main one (the business page's words).
 * Related:  lib/store-open-status.js; lib/contact-method.js (the one href
 *           owner); components/FavoriteButton.jsx; components/OfferBadge.jsx.
 */

import { useTranslations } from "next-intl";
import {
  CalendarBlank,
  UsersThree,
} from "@phosphor-icons/react";

import FavoriteButton from "@/components/FavoriteButton";
import ExternalLink from "@/components/ui/ExternalLink";
import { surfaceLook } from "@/components/ui/surface-look";
import OfferBadge from "@/components/OfferBadge";
import { CHANNEL_ICONS } from "@/lib/channel-icons";
import { contactHref, getResolvedMethod } from "@/lib/contact-method";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { storeOpenStatus } from "@/lib/store-open-status";
import { isPickupPoint } from "./MapPickupPointPanel";
import { useNow } from "@/lib/use-israel-today";
import { humanTime } from "@/lib/time-format";
import { useAuth } from "@/lib/auth-context";
import { waGreeting } from "@/lib/wa-greeting";
import { withReferralParams } from "@/lib/utils";
import { ACTION_TILE, ACTION_TILE_FACE, ACTION_TILE_LABEL, OVERLAY_ICON_SIZE } from "@/components/ui/overlay-icon-button";

const DEAL_TAG =
  `${surfaceLook("tint", "round")} inline-flex w-fit max-w-full items-center gap-1 text-primary-dark px-2 py-0.5 text-xs font-semibold`;

// Sapir 21/12 («זה אחיד»): the row's first column is the business's own main
// channel, whatever it chose, with the same word the business page uses
// (producer.detail.contact_card.aria) and the same icons (lib/channel-icons.js).
// Every link rides the map's list (ProducerListOut; Instagram, Facebook and
// table booking joined it on 21/12).
const CONTACT_TILE = {
  whatsapp: { Icon: CHANNEL_ICONS.whatsapp, newTab: true },
  phone: { Icon: CHANNEL_ICONS.phone, newTab: false },
  website: { Icon: CHANNEL_ICONS.website, newTab: true, href: (p) => withReferralParams(contactHref("website", p)) },
  email: { Icon: CHANNEL_ICONS.email, newTab: false },
  external_order: { Icon: CHANNEL_ICONS.external_order, newTab: true },
  instagram: { Icon: CHANNEL_ICONS.instagram, newTab: true },
  facebook: { Icon: CHANNEL_ICONS.facebook, newTab: true },
  reservation: { Icon: CHANNEL_ICONS.reservation, newTab: true },
};

/**
 * The one contact channel this card offers: the business's chosen channel,
 * when the map's list carries its link. A chosen channel with no link here
 * gives no button: a public phone number is not permission to offer WhatsApp
 * in its place. Only a row with no choice stored falls back to the resolver.
 * @param {any} producer
 * @returns {keyof typeof CONTACT_TILE | null}
 */
export function pickedCardContact(producer) {
  if (!producer) return null;
  const method = producer.primary_contact_method || getResolvedMethod(producer);
  if (!method || !CONTACT_TILE[method]) return null;
  return contactHref(method, producer) ? method : null;
}

const STATUS_TONE = { open: "text-primary", closing_soon: "text-gold-deep", closed: "text-fg-muted" };

/**
 * The words for a storeOpenStatus result, or null.
 * @param {import("@/lib/store-open-status").StoreOpenStatus | null} status
 * @param {(key: string, values?: Record<string, string>) => string} tRoot
 * @param {(key: string, values?: Record<string, string>) => string} tCard
 */
function statusLine(status, tRoot, tCard) {
  if (!status) return null;
  if (status.kind !== "closed") {
    // 24/7: open, with no closing time to name.
    if (status.until == null) return tRoot("opening_hours.open_now");
    // Midnight reads «24:00», the way a shop sign in Israel says it, not «0:00».
    const until = status.until === "00:00" ? "24:00" : humanTime(status.until);
    return tCard(status.kind === "open" ? "open_until" : "closing_soon", { time: until });
  }
  const time = humanTime(status.time);
  if (status.when === "day" || status.when === "next_week") {
    const key = status.when === "day" ? "closed_opens_day" : "closed_opens_next_week";
    return tCard(key, { day: tRoot(`opening_hours.weekdays.${status.dayKey}`), time });
  }
  return tCard(status.when === "today" ? "closed_opens_today" : "closed_opens_tomorrow", { time });
}

/**
 * Open now and live offers: a text line over the action row. Nothing at all
 * without either (Sapir 20/12: an empty row held only the floating heart).
 * @param {{ producer: any, location?: any }} props
 */
export default function MapPickedCardExtras({ producer, location = null }) {
  const t = useTranslations();
  const tc = useTranslations("map.producer_card");
  const now = useNow();
  if (!producer) return null;

  // Sapir 1/1/2027 (option A): at a pickup pin with pickup days the pickup
  // summary's green line says when; «סגור · נפתח ביום שלישי ב-17:00» repeated
  // the same hours. A stand with hours only keeps its open-now line.
  const saysWhen = isPickupPoint(location) && (location.pickup_days || []).some(Boolean);
  const status = saysWhen ? null : storeOpenStatus(producer, now, location);
  const statusText = statusLine(status, t, tc);
  const statusTone = STATUS_TONE[status?.kind ?? "closed"];
  const hasDeals = Boolean(producer.has_open_group_buy || producer.has_upcoming_event || producer.active_offer);

  if (!statusText && !hasDeals) return null;

  return (
    <div className="flex min-w-0 flex-col gap-1 px-3 pt-2 pb-1" data-testid="map-picked-extras">
      {statusText && (
        <p className={`text-sm font-semibold leading-5 ${statusTone}`} data-testid="map-picked-open-status" data-kind={status?.kind}>
          {statusText}
        </p>
      )}
      {hasDeals && (
        <div className="flex flex-wrap items-center gap-1" data-testid="map-picked-deals">
          {producer.has_open_group_buy && (
            <span className={DEAL_TAG} data-testid="map-picked-deal-group-buy">
              <UsersThree size={12} weight="fill" aria-hidden="true" className="shrink-0" />
              {tc("deal_group_buy")}
            </span>
          )}
          {producer.has_upcoming_event && (
            <span className={DEAL_TAG} data-testid="map-picked-deal-event">
              <CalendarBlank size={12} weight="fill" aria-hidden="true" className="shrink-0" />
              {tc("deal_event")}
            </span>
          )}
          <OfferBadge offer={producer.active_offer} variant="chip" />
        </div>
      )}
    </div>
  );
}

/**
 * The main-channel contact button and the heart, as icon + word columns for
 * the card's one action row. The link's name is its word («וואטסאפ», «אתר»,
 * «טופס הזמנות»…); for WhatsApp and a call the longer «שליחת הודעה בוואטסאפ ל…»
 * stays as its tooltip.
 * `part` (Sapir 21/12, contact first and the heart last, Waze / Google Maps
 * between them): "contact" = only the contact link, "save" = only the
 * heart, "all" = both. Returns a fragment: the row owns the layout.
 * @param {{ producer: any, part?: "contact" | "save" | "all" }} props
 */
export function MapPickedCardActions({ producer, part = "all" }) {
  const t = useTranslations();
  const tc = useTranslations("map.producer_card");
  const tw = useTranslations("producer.detail.contact_card.aria");
  const { user } = useAuth();
  if (!producer) return null;
  const contact = pickedCardContact(producer);
  const tile = contact ? CONTACT_TILE[contact] : null;
  const href = !tile ? null : tile.href ? tile.href(producer) : contactHref(contact, producer, waGreeting(t, producer));
  const ContactIcon = tile?.Icon;
  // The long «שליחת הודעה בוואטסאפ ל…» tooltip exists for WhatsApp and a call.
  const title = contact === "whatsapp" || contact === "phone" ? tc(`contact_${contact}_aria`, { name: producer.name || "" }) : undefined;
  const isOwner = Boolean(user && user.producer_id === producer.id);
  return (
    <>
      {href && part !== "save" && (
        <ExternalLink
          href={href}
          newTab={tile.newTab}
          onClick={() => trackPrimaryCtaClick(producer.id, contact)}
          title={title}
          data-testid={`map-picked-contact-${contact}`}
          className={ACTION_TILE}
        >
          <span className={ACTION_TILE_FACE}>
            <ContactIcon size={OVERLAY_ICON_SIZE} weight="regular" aria-hidden="true" />
          </span>
          <span className={ACTION_TILE_LABEL}>{tw(contact)}</span>
        </ExternalLink>
      )}
      {!isOwner && part !== "contact" && (
        <span data-testid="map-picked-heart" className="contents">
          <FavoriteButton producerId={producer.id} producerName={producer.name || ""} variant="action" />
        </span>
      )}
    </>
  );
}
