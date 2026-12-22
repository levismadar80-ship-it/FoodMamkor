// @ts-check
"use client";

import { distinctFrom } from "@/lib/distinct-text";
import HubFaqLink from "@/components/HubFaqLink"; // MEH-3949
import { useEffect, useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import { ShoppingCart, Clock, MapPin, Truck, CalendarBlank, ArrowRight } from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import HubShell from "@/components/HubShell";
import api from "@/lib/api";
import { useApi } from "@/lib/use-api";
import Image from "next/image";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
// MEH-1140: canonical shekel format ("35₪") — one owner in lib/utils.
import { formatPrice } from "@/lib/utils";
import { groupBuyProgressPct, groupBuyDiscountPct } from "@/lib/group-buy-progress"; // MEH-2540, MEH-2544
import CitySearch from "@/components/CitySearch";
import ChipScrollRow from "@/components/ChipScrollRow";
import { dropZeroChips } from "@/lib/chip-gate"; // MEH-3128
import { CountGroupBuysByStatusGroupBuysCountsGetResponse as StatusCountsOut } from "@/lib/generated/api.zod";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import HubAlertHint from "@/components/HubAlertHint";
import HostAddCta from "@/components/HostAddCta";
import { GROUP_BUYS_GUIDE_PATH } from "@/lib/tool-guides";
import { SkeletonBlock } from "@/components/Skeleton";
import { parseNaiveUtc } from "@/lib/dates";
import StruckPrice from "@/components/ui/StruckPrice";
import { useNow } from "@/lib/use-israel-today";
import { pickupWindowText } from "@/lib/group-buy-pickup"; // MEH-3597

// MEH-3013: the hero photo is the hub's shared one (components/HubShell.jsx);
// this page's own MEH-797 photo retired so a tab switch never swaps images.

// MEH-2544: image-led card (Groupon), the discount as a badge, progress
// framed as how many more are needed (Pinduoduo / Kickstarter), the deadline
// and the pickup line as trust cues. The whole card is the link. The photo is
// the business's first image (producer_image_url) — a group buy has none of
// its own; none, or one that fails to load → the cart on green-50.
function GroupBuyCard({ gb }) {
  const t = useTranslations("group_buys.card");
  const td = useTranslations("group_buys.detail");
  const locale = useLocale();
  const now = useNow(); // MEH-3987: never the clock in a component body
  // MEH-3597: no pickup time on a delivery-only group.
  const deliveryOnly = Boolean(gb.delivery_note) && !gb.pickup_note && !gb.fulfillment_note;
  const pickupWhen = deliveryOnly ? null : pickupWindowText(gb.pickup_starts_at, gb.pickup_ends_at, locale);
  const funded = gb.status === "funded";
  const pct = groupBuyProgressPct(gb.commits_count, gb.min_participants);
  // MEH-3219 B13: naive UTC, parsed as UTC.
  const deadline = parseNaiveUtc(gb.deadline) ?? new Date(NaN);
  const daysLeft = Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / 86400000));
  const discount = groupBuyDiscountPct(gb.price_per_unit_regular, gb.price_per_unit_group);
  const remaining = Math.max(0, gb.min_participants - gb.commits_count);
  const imgSrc = gb.producer_image_url
    ? optimizeCloudinary(gb.producer_image_url, { aspectRatio: IMAGE_RATIOS.banner, width: 750 })
    : null;
  const [failedSrc, setFailedSrc] = useState(null);
  const showImg = imgSrc && failedSrc !== imgSrc;

  return (
    <Link
      href={`/group-buys/${gb.id}`}
      data-testid="group-buy-card"
      className="group bg-surface rounded-lg border border-border overflow-hidden flex flex-col hover:border-primary transition focus-ring"
    >
      <div className="relative aspect-[16/9] bg-green-50 overflow-hidden">
        {showImg ? (
          <Image
            src={imgSrc}
            alt=""
            fill
            sizes="(max-width: 639px) calc(100vw - 32px), (max-width: 1023px) calc(50vw - 28px), 320px"
            className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            onError={() => setFailedSrc(imgSrc)}
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center" data-testid="group-buy-image-missing">
            <ShoppingCart size={48} weight="regular" className="text-primary/70" aria-hidden="true" />
          </div>
        )}
        {discount > 0 && (
          // The pill takes the page's direction, so start-3 is the start
          // corner and «המחיר נפתח!» keeps the other one. dir="ltr" sits on
          // the number alone: on the pill it moved it to the left, under the
          // funded pill (MEH-4605).
          <span
            data-testid="group-buy-discount"
            className="absolute top-3 start-3 bg-primary text-white text-sm font-bold px-2.5 py-1 rounded-full"
          >
            <bdi dir="ltr">-{discount}%</bdi>
          </span>
        )}
        {funded && (
          <span className="absolute top-3 end-3 bg-surface text-primary text-xs font-bold px-2.5 py-1 rounded-full">
            {t("funded_banner")}
          </span>
        )}
      </div>

      <div className="p-4 flex flex-col gap-2 flex-1">
        <p className="text-sm text-fg-muted">
          {[gb.producer_name, gb.city].filter(Boolean).join(" · ")}
        </p>
        <h2 className="font-headline-md text-lg font-bold text-text leading-snug line-clamp-2">
          {gb.title}
        </h2>
        {/* MEH-2472: what is being bought. */}
        {/* MEH-4451: hidden when it only repeats the title. */}
        {distinctFrom(gb.product_name, gb.title) && (
          <p className="text-sm text-text" data-testid="group-buy-product-name">
            {gb.product_name}
          </p>
        )}

        {/* MEH-863 F11: dir="ltr" keeps ₪ + digits in order inside RTL. */}
        <div className="flex items-baseline gap-2 mt-1">
          <span dir="ltr" className="text-2xl font-bold text-primary">
            {formatPrice(Number(gb.price_per_unit_group).toFixed(0))}
          </span>
          <StruckPrice className="text-sm">{formatPrice(Number(gb.price_per_unit_regular).toFixed(0))}</StruckPrice>
          {gb.unit && <span className="text-xs text-fg-muted">{t("unit_prefix", { unit: gb.unit })}</span>}
        </div>

        <div className="mt-1">
          <div className="w-full bg-border rounded-full h-2.5 overflow-hidden">
            <div className="h-2.5 rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-sm font-medium text-text" data-testid="group-buy-progress-line">
            {/* MEH-3289 · MEH-3588: from the minimum on, the count alone —
                «5 מתוך 5» read as «full» (see detail page). */}
            {gb.commits_count >= gb.min_participants
              ? t("progress_joined", { commits: gb.commits_count })
              : funded || remaining === 0
              ? t("progress_label", { commits: gb.commits_count, min: gb.min_participants })
              : td("remaining_to_open", { n: remaining })}
          </p>
        </div>

        <div className="mt-auto pt-2 flex flex-col gap-1 text-sm text-fg-muted">
          {/* MEH-2233: this card is in the ISR HTML too, which can be older
              than the moment it hydrates, so the day count may differ by one.
              The quiet refresh after mount brings the list itself up to date. */}
          <span className="inline-flex items-center gap-1.5" suppressHydrationWarning>
            <Clock size={16} aria-hidden="true" className="shrink-0" />
            {daysLeft > 0 ? t("days_left", { days: daysLeft }) : t("expired")}
          </span>
          {pickupWhen && (
            <span className="inline-flex items-start gap-1.5 min-w-0" data-testid="group-buy-card-pickup-window">
              <CalendarBlank size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
              {/* wraps, not truncate: the hours are at the end of the line */}
              <span>{t("pickup_when", { when: pickupWhen })}</span>
            </span>
          )}
          {/* MEH-2621 split (UI): one short line per answer (pickup / delivery); a group
              made before the split shows its single note as before. */}
          {(gb.pickup_note || gb.delivery_note
            ? [
                ["pickup", MapPin, gb.pickup_note],
                ["delivery", Truck, gb.delivery_note],
              ]
            : [["fulfillment", MapPin, gb.fulfillment_note]]
          )
            .filter(([, , note]) => note)
            .map(([kind, Icon, note]) => (
              <span key={kind} className="inline-flex items-start gap-1.5 min-w-0" data-testid={`group-buy-card-${kind}`}>
                <Icon size={16} aria-hidden="true" className="shrink-0 mt-0.5" />
                {/* Design pass 09/12: two lines, not one. A pickup note usually
                    ends with its hours («…יום ה' שאחרי סגירת הקבוצה, 17:00»),
                    and one truncated line cut exactly them off at 390. */}
                <span className="line-clamp-2">{note}</span>
              </span>
            ))}
        </div>
      </div>
    </Link>
  );
}

/**
 * @param {{ initialItems?: any[] | null, initialCounts?: object | null, serverSupply?: { rescue?: number | null } | null }} props
 *   MEH-2233: the server's first list (status «open», no city) and its counts;
 *   null or absent = the client fetches, as before. MEH-3076: `serverSupply`
 *   is the rescue tab's count read on the server, for the hub tab row.
 */
export default function GroupBuysClient({ initialItems = null, initialCounts = null, serverSupply = null }) {
  const t = useTranslations("group_buys.list");
  const tHub = useTranslations("events.list");
  // home.whats_on.eyebrow: «קרוב לבית» / "Close to home" — the tab-neutral
  // eyebrow (events.list.eyebrow_events reads "EVENTS" in en).
  const tWhatsOn = useTranslations("home.whats_on");
  const tErr = useTranslations();
  // MEH-2233: the server's list is the first paint for its own query (status
  // «open», no city), then refreshed quietly (no skeleton): the HTML can be up
  // to a minute old, and a Back from a group page replays the router's cached
  // copy. A failed refresh keeps the server's list on screen. Fixed at mount.
  const [initialList] = useState(() => (Array.isArray(initialItems) ? initialItems : null));
  const [city, setCity] = useState("");
  // MEH-3736 → MEH-3857: the city the user saved on the site is offered as
  // the first option of the empty city field, not filled in after the load.
  // Filling it in changed the field and the chip row a moment after the first
  // paint (staging, iPhone, 25/11).
  const [statusFilter, setStatusFilter] = useState("open");
  const statusKeys = useMemo(() => ({ [statusFilter]: true }), [statusFilter]);
  // MEH-3128: rows per status tab for this city — a tab with 0 is not drawn.
  // null = unknown (loading or failed) → every tab, as before.
  const [initialParsedCounts] = useState(() => {
    const parsed = initialCounts ? StatusCountsOut.safeParse(initialCounts) : null;
    return parsed?.success ? parsed.data : null;
  });
  // MEH-2233: the server's counts draw the first tabs; the effect still asks
  // for fresh ones, which replace them without a flicker.
  const [statusCounts, setStatusCounts] = useState(initialParsedCounts);
  useEffect(() => {
    let live = true;
    // The last city's counts stand in while this one loads (no flicker per
    // keystroke); a response for an older city is dropped (`live`).
    api
      .get("/group-buys/counts", { params: city ? { city } : {} })
      // Zod before use (rule 19); a shape we don't know shows every tab.
      .then((r) => {
        if (!live) return;
        const parsed = StatusCountsOut.safeParse(r.data);
        setStatusCounts(parsed.success ? parsed.data : null);
      })
      .catch(() => live && setStatusCounts(null));
    return () => {
      live = false;
    };
  }, [city]);

  // MEH-4467: the list is a keyed read (useApi, SWR), not a load() that an
  // effect calls. Each city / status is its own key, so an older answer can
  // never land under a newer filter (MEH-3736 kept a request counter for
  // that). A filter change shows the skeleton, as before.
  const listParams = city ? { status: statusFilter, city } : { status: statusFilter };
  const isSeedQuery = !city && statusFilter === "open";
  const list = useApi("/group-buys", {
    params: listParams,
    fallbackData: isSeedQuery && initialList ? initialList : undefined,
  });
  /** @type {any[]} */
  const items = Array.isArray(list.data) ? list.data : [];
  // MEH-863 F12: a failed read is its own state (retry), not the empty list —
  // unless rows are on screen (the server's list, MEH-2233).
  const error = Boolean(list.error) && list.data === undefined && !list.isValidating;
  // First answer for this query, or a retry after a failure.
  const loading = list.data === undefined && (!list.error || list.isValidating);
  const load = () => list.mutate();

  return (
    <div>
      {/* MEH-3013: the hub's shared head — the same photo hero, type and
          tab-row position as /events, /experiences and /rescue (it was a
          short centred hero here). Own H1/subtitle (Sapir
          11/11); the eyebrow is the hub's existing one. */}
      <HubShell
        active="groupBuys"
        eyebrow={tWhatsOn("eyebrow")}
        title={t("hero_title")}
        subtitle={t("hero_subtitle")}
        serverSupply={serverSupply}
      />

      <div className="max-w-5xl mx-auto px-4 pt-4 pb-16">
        {/* Filters — MEH-3013: the same toolbar shape as the other hub tabs
            (EventsClient): city field (same width and wording), then the chip
            row in the shared ChipScrollRow style. Status stays single-select:
            the click handler sets one key. */}
        <div className="flex items-center gap-2 md:gap-3">
          <CitySearch
            id="group-buys-city"
            label={tHub("filter_city_label")}
            value={city}
            onChange={(v) => setCity(v)}
            suggestSavedCity
            placeholder={tHub("filter_city_placeholder")}
            className="flex-1 md:max-w-xs"
          />
        </div>
        <div className="pt-3 mb-3">
          <ChipScrollRow
            variant="toggle"
            data-chip-gate="dropZeroChips"
            chips={dropZeroChips({
              chips: [
                { key: "open", label: t("status_open") },
                { key: "funded", label: t("status_funded") },
                { key: "fulfilled", label: t("status_fulfilled") },
              ],
              counts: statusCounts,
              active: [statusFilter],
            })}
            activeKeys={statusKeys}
            onChipClick={(key) => setStatusFilter(key)}
          />
        </div>

        {/* MEH-2620: one line under the chips says what the selected tab
            holds — copy approved by Sapir 30/10. MEH-3289: a funded group
            takes joiners until it is full or the deadline passes, and the
            funded line says so. */}
        <p className="text-sm text-fg-muted" aria-live="polite" data-testid="group-buys-status-hint">
          {t(`status_hint_${statusFilter}`)}
        </p>
        {/* MEH-3949: the questions sit under the list; with many groups
            nobody scrolls that far, so the way there is up here — outside
            the live region, so a chip change does not read it again. A
            sibling, not a wrapper: the hint stays right after the chip row
            (e2e/flows/49-saved-city-no-flip.spec.ts reads it that way). */}
        <p className="text-sm mt-1 mb-6">
          <HubFaqLink hub="groupBuys" variant="list" />
        </p>

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <SkeletonBlock as="div" key={i} className="h-64 rounded-lg" />
            ))}
          </div>
        ) : error ? (
          // MEH-863 F12: distinct error state with retry (not the empty state).
          <div className="text-center py-20" data-testid="group-buys-error">
            <p className="text-fg-muted mb-4">{tErr("error.generic")}</p>
            <Button
              onClick={() => load()}
              variant="primary" size="lg"
            >
              {tErr("errors.boundary.retry")}
            </Button>
          </div>
        ) : items.length === 0 ? (
          // MEH-2994: the shared empty state (was a hand-built copy of it,
          // MEH-862) — same icon and the same two strings.
          <div data-testid="group-buys-empty">
            <EmptyState icon={ShoppingCart} circle size="md" title={t("empty_title")} description={t("empty_subtitle")} headingLevel={2} />
            {/* MEH-3117: the way out — the group-buy alert (MEH-2828). */}
            <HubAlertHint kind="group_buys" className="-mt-6 pb-12" />
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {items.map((gb) => (
              <GroupBuyCard key={gb.id} gb={gb} />
            ))}
          </div>
        )}
      </div>

      {/* 22/12/2026 (Sapir chose it, word for word): the same end-of-list
          line as «הוסיפו אירוע» on /events (EventsClient), for a business
          that reads the list. Owner → the dashboard form; anyone else → the
          «how it works» guide; admin → nothing (HostAddCta). Not drawn while
          the list loads or failed, for the same layout-shift reason as on
          /events (MEH-3809): drawn with the rows, it is inserted, not moved. */}
      {!loading && !error && (
        <div className="max-w-5xl mx-auto px-4 pt-8 pb-4 flex justify-center empty:hidden" data-testid="group-buys-add-footer">
          <HostAddCta
            href="/producer/dashboard/group-buys"
            guestHref={GROUP_BUYS_GUIDE_PATH}
            variant="text"
            size="sm"
            testId="group-buys-add-cta"
            className="min-w-0 hover:underline"
            trailingIcon={<ArrowRight size={16} weight="bold" aria-hidden="true" className="rtl:rotate-180" />}
          >
            {t("add_cta")}
          </HostAddCta>
        </div>
      )}
    </div>
  );
}
