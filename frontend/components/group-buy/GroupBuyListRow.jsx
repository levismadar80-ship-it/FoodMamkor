// @ts-check
"use client";
/**
 * Module:   GroupBuyListRow
 * Purpose:  One group buy as a row of the hub lists: the closing day in the
 *           rail, then what is bought and from whom, the group price against
 *           the regular one, how many more are needed, and how it is received.
 *           The photo is the business's first image (a group buy has none of
 *           its own); none, or one that fails to load → the people tile.
 * Does NOT: join. The row is a link to the group's own page.
 * Related:  components/ui/OfferRow.jsx (the row's shape) ·
 *           app/[locale]/group-buys/GroupBuysClient.jsx (the list)
 * History:  MEH-2544 (the card) · MEH-4467 (a row like the other three tabs,
 *           Sapir 27/12/2026; was GroupBuyCard inside GroupBuysClient)
 */
import { CalendarBlank, Clock, MapPin, Truck, UsersThree } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";

import CardHeart from "@/components/CardHeart";
import GroupBuyTimeLeft from "@/components/group-buy/GroupBuyTimeLeft";
import DotFacts from "@/components/ui/DotFacts";
import Heading from "@/components/ui/Heading";
import OfferRow, { OFFER_ROW_TITLE, useOfferPhoto } from "@/components/ui/OfferRow";
import StruckPrice from "@/components/ui/StruckPrice";
import { distinctFrom } from "@/lib/distinct-text";
import { groupBuyDeadlineParts } from "@/lib/group-buy-deadline";
import { groupBuyJoinState } from "@/lib/group-buy-join";
import { pickupWindowText } from "@/lib/group-buy-pickup"; // MEH-3597
import { groupBuyDiscountPct, groupBuyJoined, groupBuyProgressPct } from "@/lib/group-buy-progress"; // MEH-2540, MEH-2544
import { hebrewLang } from "@/lib/hebrew-lang";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";
import { useCityLabel } from "@/lib/place-names-context";
import { useNow } from "@/lib/use-israel-today";
import { formatPrice } from "@/lib/utils";

// One known prefix per pass, with an explicit separator; repeated prefixes
// are removed one at a time (a nested quantifier here is a ReDoS shape).
const GROUP_BUY_PREFIX = /^(?:קבוצת רכישה|group buy)\s*[:：–—-]\s*/iu;
/** @param {string | null | undefined} title */
function stripGroupBuyPrefix(title) {
  let rest = title ?? "";
  while (GROUP_BUY_PREFIX.test(rest)) rest = rest.replace(GROUP_BUY_PREFIX, "");
  return rest.trim();
}

/** @param {{ gb: any, lead?: boolean, headingLevel?: 2 | 3 }} props */
export default function GroupBuyListRow({ gb, lead = false, headingLevel = 2 }) {
  // The page already identifies the offer type; drop only a known prefix
  // with an explicit separator. Keep the seller’s stored title untouched.
  const title = stripGroupBuyPrefix(gb.title) || gb.title;
  const t = useTranslations("group_buys.card");
  const cityLabel = useCityLabel();
  const locale = useLocale();
  const photo = useOfferPhoto(gb.producer_image_url, lead);
  const closes = groupBuyDeadlineParts(gb.deadline, locale);
  const discount = groupBuyDiscountPct(gb.price_per_unit_regular, gb.price_per_unit_group);

  return (
    <OfferRow
      href={`/group-buys/${gb.id}`}
      testId="group-buy-card"
      partPrefix="group-buy-card"
      photo={photo}
      lead={lead}
      heart={gb.producer_id && <CardHeart producer={{ id: gb.producer_id, name: gb.producer_name }} variant="row" />}
      tile={<UsersThree size={24} weight="regular" data-testid="group-buy-image-missing" />}
      rail={
        <>
          <span className="text-xs font-semibold text-fg-muted">{t("until_label")}</span>
          <span className="font-headline-display font-bold text-3xl md:text-5xl leading-none text-text numeric" data-testid="group-buy-card-day">
            {closes.day}
          </span>
          <span className="text-xs font-semibold text-fg-muted mt-1">{closes.weekday}</span>
          <span className="text-xs text-fg-muted">{closes.month}</span>
        </>
      }
      below={<GroupBuyFacts gb={gb} />}
    >
      <Heading level={headingLevel} size={3} className={`${OFFER_ROW_TITLE} md:text-2xl line-clamp-2`} lang={hebrewLang(title)}>
        <bdi>{title}</bdi>
      </Heading>
      <DotFacts className="text-sm text-fg-muted mt-1" facts={[gb.producer_name, cityLabel(gb.city)]} />
      {/* MEH-2472: what is being bought. MEH-4451: hidden when it only repeats the title. */}
      {distinctFrom(gb.product_name, title) && (
        <p className="text-sm text-text mt-1" data-testid="group-buy-product-name" lang={hebrewLang(gb.product_name)}>
          {gb.product_name}
        </p>
      )}
      {/* No forced direction: the shekel sign sits on the same side as in the struck price
          beside it and in the sentences around it (finding 17, 24/12). */}
      <div className="flex flex-wrap items-baseline gap-x-2 mt-2">
        <span className="font-headline-display text-xl md:text-2xl font-bold text-text numeric">{formatPrice(gb.price_per_unit_group)}</span>
        <StruckPrice className="text-sm">{formatPrice(gb.price_per_unit_regular)}</StruckPrice>
        {gb.unit && <span className="text-xs text-fg-muted">{t("unit_prefix", { unit: gb.unit })}</span>}
        {discount > 0 && (
          <span className="text-sm font-bold text-primary" data-testid="group-buy-discount">
            <bdi dir="ltr">-{discount}%</bdi>
          </span>
        )}
      </div>
      {gb.status === "funded" && <p className="mt-1 text-xs font-bold text-primary">{t("funded_banner")}</p>}
    </OfferRow>
  );
}

/**
 * How far the group is, and when and how it is received.
 * @param {{ gb: any }} props
 */
function GroupBuyFacts({ gb }) {
  const t = useTranslations("group_buys.card");
  const td = useTranslations("group_buys.detail");
  const locale = useLocale();
  const now = useNow(); // MEH-3987: never the clock in a component body
  const joined = groupBuyJoined(gb); // MEH-4802: off-site people too
  const remaining = Math.max(0, gb.min_participants - joined);
  // Full or stopped: the row must not ask for more people.
  const noMoreJoins = ["full", "closed"].includes(groupBuyJoinState(gb, now));
  // MEH-3597: no pickup time on a delivery-only group.
  const deliveryOnly = Boolean(gb.delivery_note) && !gb.pickup_note && !gb.fulfillment_note;
  const pickupWhen = deliveryOnly ? null : pickupWindowText(gb.pickup_starts_at, gb.pickup_ends_at, locale);
  // MEH-3289 · MEH-3588: from the minimum on, the count alone — «5 מתוך 5»
  // read as «full» (see detail page).
  let progress = td("remaining_to_open", { n: remaining });
  if (joined >= gb.min_participants || noMoreJoins) progress = t("progress_joined", { commits: joined });
  else if (gb.status === "funded") progress = t("progress_label", { commits: joined, min: gb.min_participants });
  // One short line per answer (pickup / delivery); a group made
  // before the split shows its single note as before.
  /** @type {[string, import("@phosphor-icons/react").Icon, string | null][]} */
  const notes = gb.pickup_note || gb.delivery_note
    ? [["pickup", MapPin, gb.pickup_note], ["delivery", Truck, gb.delivery_note]]
    : [["fulfillment", MapPin, gb.fulfillment_note]];

  return (
    <>
      <div className="mt-3 max-w-sm">
        <div className="w-full bg-border rounded-full h-2 overflow-hidden">
          <div className="h-2 rounded-full bg-primary" style={{ width: `${groupBuyProgressPct(joined, gb.min_participants)}%` }} />
        </div>
        <p className="mt-1.5 text-sm font-medium text-text" data-testid="group-buy-progress-line">{progress}</p>
      </div>
      <div className="mt-2 flex flex-col gap-1 text-sm text-fg-muted">
        {/* MEH-2233: this row is in the ISR HTML too, which can be older than
            the moment it hydrates, so the day count may differ by one. */}
        <span className="inline-flex items-center gap-1.5" suppressHydrationWarning>
          <Clock size={16} aria-hidden="true" className="shrink-0" />
          <GroupBuyTimeLeft gb={gb} now={now.getTime()} />
        </span>
        {pickupWhen && (
          <span className="inline-flex items-start gap-1.5 min-w-0" data-testid="group-buy-card-pickup-window">
            <CalendarBlank size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            {/* wraps, not truncate: the hours are at the end of the line */}
            <span>{t("pickup_when", { when: pickupWhen })}</span>
          </span>
        )}
        {notes.filter(([, , note]) => note).map(([kind, Icon, note]) => (
          <span key={kind} className="inline-flex items-start gap-1.5 min-w-0" data-testid={`group-buy-card-${kind}`}>
            <Icon size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
            {/* Two lines, not one: a pickup note usually ends with its hours. */}
            <span className="line-clamp-2" lang={hebrewLang(note)}><bdi>{keepNumbersWhole(note)}</bdi></span>
          </span>
        ))}
      </div>
    </>
  );
}
