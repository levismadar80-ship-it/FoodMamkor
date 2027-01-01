// @ts-check
"use client";

/**
 * Module:   EventsCalendarCard
 * Purpose:  Under the events: subscribe your own calendar to the events of the
 *           town picked (or of every town), so a new one appears there by
 *           itself (Sapir 28/12/2026, instead of an email).
 * Touches:  nothing; both links open the visitor's own calendar.
 * Does NOT: know who subscribed, or offer the experiences (most have no single
 *           date). Google's phone app cannot add a calendar by its address, so
 *           the card says that this one is done on a computer.
 * Related:  lib/calendar-links.js, backend/app/services/event_feed.py,
 *           components/dashboard/orders/OrderCalendarFeedCard.jsx (the owner's)
 * History:  MEH-4467 (creation)
 */

import { ACTION_PAD, ActionIcon } from "@/components/ui/ActionButton";
import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Card from "@/components/ui/Card";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import { buttonLook } from "@/components/ui/Button";
import { eventsFeedUrl, googleHref, webcalHref } from "@/lib/calendar-links";

/** @param {{ city: string, cityName: string }} props `city` as the list asks for it, `cityName` as the page says it */
export default function EventsCalendarCard({ city, cityName }) {
  const t = useTranslations("events.list.calendar_feed");
  const tCommon = useTranslations("common");
  const url = eventsFeedUrl(city);
  const look = `${buttonLook("outlined", "sm")} ${ACTION_PAD}`;
  return (
    <div className="max-w-7xl mx-auto px-4 pt-4">
      <Card as="section" className="space-y-3" aria-labelledby="events-feed-title" data-testid="events-calendar-feed">
        <Heading level={2} size={4} id="events-feed-title">
          {city ? t("title_city", { city: cityName }) : t("title_all")}
        </Heading>
        <p className="text-sm text-fg-muted">{t("body")}</p>
        <ActionRow>
          <ExternalLink href={webcalHref(url)} className={look} data-testid="events-feed-iphone">
            <ActionIcon action="calendar" />
            {tCommon("add_to_iphone_calendar")}
          </ExternalLink>
          {/* Google adds a calendar by address only on a computer, so a phone has the note and no button that leads nowhere. */}
          <ExternalLink href={googleHref(url)} newTab className={`${look} max-md:hidden`} data-testid="events-feed-google">
            <ActionIcon action="calendar" />
            {tCommon("add_to_google_calendar")}
          </ExternalLink>
        </ActionRow>
        <p className="text-xs text-fg-muted">{t("google_note")}</p>
      </Card>
    </div>
  );
}
