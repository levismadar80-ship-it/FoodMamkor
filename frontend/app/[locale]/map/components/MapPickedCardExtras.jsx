// @ts-check
"use client";

/**
 * Module:   MapPickedCardExtras
 * Purpose:  MEH-4622 (Sapir 11/12) — what helps decide from the picked card
 *           itself, without opening the business page: whether the shop is
 *           open now, the offers running right now (an open group buy, an
 *           upcoming event, the business's own offer), a WhatsApp or call
 *           button, and the heart that saves the business.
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
 *           no readable hours → no status; no offer → no tags; contact method
 *           not WhatsApp / phone, or no number → no contact button. The heart
 *           is always there (a guest tap opens the login prompt, like the
 *           business page), except for the business's own owner.
 * Amends:   MEH-1243 kept contact off the map ("contact happens on the
 *           profile"). Sapir's 11/12 decision brings ONE contact button here,
 *           and only for the two channels a phone opens directly.
 * Related:  lib/store-open-status.js; lib/contact-method.js (the one href
 *           owner); components/FavoriteButton.jsx; components/OfferBadge.jsx.
 */

import { useTranslations } from "next-intl";
import { CalendarBlank, Phone, UsersThree, WhatsappLogo } from "@phosphor-icons/react";

import FavoriteButton from "@/components/FavoriteButton";
import ExternalLink from "@/components/ui/ExternalLink";
import OfferBadge from "@/components/OfferBadge";
import { contactHref, getResolvedMethod } from "@/lib/contact-method";
import { trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { storeOpenStatus } from "@/lib/store-open-status";
import { useNow } from "@/lib/use-israel-today";
import { humanTime } from "@/lib/time-format";
import { useAuth } from "@/lib/auth-context";
import { waGreeting } from "@/lib/wa-greeting";
import { ACTION_TILE, ACTION_TILE_FACE, ACTION_TILE_LABEL, OVERLAY_ICON_SIZE } from "@/components/ui/overlay-icon-button";

const DEAL_TAG =
  "inline-flex w-fit max-w-full items-center gap-1 rounded-full bg-primary/10 border border-primary/30 text-primary px-2 py-0.5 text-2xs font-semibold";

/**
 * The one contact channel this card offers: WhatsApp or a call, only when it
 * is the business's resolved channel and the number builds a link.
 * @param {any} producer
 * @returns {"whatsapp" | "phone" | null}
 */
export function pickedCardContact(producer) {
  const selectedMethod = producer?.primary_contact_method;
  // List responses can omit the link for a non-phone channel. A public
  // phone number is not permission to offer WhatsApp in its place.
  if (selectedMethod && selectedMethod !== "whatsapp" && selectedMethod !== "phone") return null;
  const method = getResolvedMethod(producer);
  if (method !== "whatsapp" && method !== "phone") return null;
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

  const status = storeOpenStatus(producer, now, location);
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
 * The WhatsApp / call button and the heart, as icon + word columns for the
 * card's one action row. The link's name is its word («וואטסאפ», «התקשרו»);
 * the longer «שליחת הודעה בוואטסאפ ל…» stays as its tooltip.
 * `part` (Sapir 21/12, contact first and the heart last, Waze / Google Maps
 * between them): "contact" = only the WhatsApp / call link, "save" = only the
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
  const href = contact ? contactHref(contact, producer, waGreeting(t, producer)) : null;
  const isOwner = Boolean(user && user.producer_id === producer.id);
  return (
    <>
      {href && part !== "save" && (
        <ExternalLink
          href={href}
          newTab={contact === "whatsapp"}
          onClick={() => trackPrimaryCtaClick(producer.id, contact)}
          title={tc(`contact_${contact}_aria`, { name: producer.name || "" })}
          data-testid={`map-picked-contact-${contact}`}
          className={ACTION_TILE}
        >
          <span className={ACTION_TILE_FACE}>
            {contact === "whatsapp" ? (
              <WhatsappLogo size={OVERLAY_ICON_SIZE} weight="regular" aria-hidden="true" />
            ) : (
              <Phone size={OVERLAY_ICON_SIZE} weight="regular" aria-hidden="true" />
            )}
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
