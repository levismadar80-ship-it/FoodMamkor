// @ts-check
"use client";

import { distinctFrom } from "@/lib/distinct-text";
import HubFaqLink from "@/components/HubFaqLink"; // MEH-3949
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import { UsersThree, Clock, MapPin, Truck, CalendarBlank, ArrowRight, Info } from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import DiscoveryEntryRow from "@/components/DiscoveryEntryRow";
import DiscoveryBar from "@/components/DiscoveryBar";
import LocationModal from "@/components/LocationModal";
import { useSavedCityOffer } from "@/components/SavedCityOffer";
import HubShell from "@/components/HubShell";
import api from "@/lib/api";
import { useApi } from "@/lib/use-api";
import Image from "next/image";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
// MEH-1140: canonical shekel format ("35₪") — one owner in lib/utils.
import { formatPrice } from "@/lib/utils";
import { groupBuyProgressPct, groupBuyDiscountPct, groupBuyJoined } from "@/lib/group-buy-progress"; // MEH-2540, MEH-2544
import OfferSearchNoMatch from "@/components/OfferSearchNoMatch";
import { useScopedSearch } from "@/lib/use-scoped-search";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import FilterSheet from "@/components/FilterSheet";
import FilterSheetSection from "@/components/FilterSheetSection";
import { useMobileDiscoveryPanel } from "@/lib/mobile-discovery-toolbar";
// eslint-disable-next-line structural/saved-city-render -- the city dialog is closed until she taps, and the city button offers it from the first frame (spec 49)
import { useUserCityInRender } from "@/lib/use-user-city"; // MEH-3736
import ChipScrollRow from "@/components/ChipScrollRow";
import PillChoice from "@/components/ui/PillChoice";
import { dropZeroChips } from "@/lib/chip-gate"; // MEH-3128
import { CountGroupBuysByStatusGroupBuysCountsGetResponse as StatusCountsOut } from "@/lib/generated/api.zod";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import EmptyState from "@/components/ui/EmptyState";
import EmptyPageBusinesses from "@/components/EmptyPageBusinesses";
import HubAlertHint from "@/components/HubAlertHint";
import HostAddCta from "@/components/HostAddCta";
import { GROUP_BUYS_GUIDE_PATH } from "@/lib/tool-guides";
import { SkeletonBlock } from "@/components/Skeleton";
import { groupBuyDaysLeft } from "@/lib/group-buy-deadline";
import StruckPrice from "@/components/ui/StruckPrice";
import OfferListMedia from "@/components/ui/OfferListMedia";
import { CARD_SURFACE, CARD_SURFACE_HOVER } from "@/components/ui/cardSurface";
import { useNow } from "@/lib/use-israel-today";
import { hebrewLang } from "@/lib/hebrew-lang";
import { pickupWindowText } from "@/lib/group-buy-pickup"; // MEH-3597
import { useCityLabel } from "@/lib/place-names-context";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

const NO_BUSINESS_FACETS = []; // The shared sheet contains only city and group status.

// One known prefix per pass, with an explicit separator; repeated prefixes
// are removed one at a time (a nested quantifier here is a ReDoS shape).
const GROUP_BUY_PREFIX = /^(?:קבוצת רכישה|group buy)\s*[:：–—-]\s*/iu;
function stripGroupBuyPrefix(title) {
  let rest = title ?? "";
  while (GROUP_BUY_PREFIX.test(rest)) rest = rest.replace(GROUP_BUY_PREFIX, "");
  return rest.trim();
}

// MEH-2544: image-led card (Groupon), the discount as a badge, progress
// framed as how many more are needed (Pinduoduo / Kickstarter), the deadline
// and the pickup line as trust cues. The whole card is the link. The photo is
// the business's first image (producer_image_url) — a group buy has none of
// its own; none, or one that fails to load → the cart on green-50.
//
// `wide` (24/12/2026): the only group on the page fills the row from md, the
// photo beside the words, instead of one narrow card and an empty half.
function GroupBuyCard({ gb, wide = false }) {
  // The page already identifies the offer type; drop only a known prefix
  // with an explicit separator. Keep the seller’s stored title untouched.
  const title = stripGroupBuyPrefix(gb.title) || gb.title;
  const t = useTranslations("group_buys.card");
  const cityLabel = useCityLabel();
  const td = useTranslations("group_buys.detail");
  const locale = useLocale();
  const now = useNow(); // MEH-3987: never the clock in a component body
  // MEH-3597: no pickup time on a delivery-only group.
  const deliveryOnly = Boolean(gb.delivery_note) && !gb.pickup_note && !gb.fulfillment_note;
  const pickupWhen = deliveryOnly ? null : pickupWindowText(gb.pickup_starts_at, gb.pickup_ends_at, locale);
  const funded = gb.status === "funded";
  const joined = groupBuyJoined(gb); // MEH-4802: off-site people too
  const pct = groupBuyProgressPct(joined, gb.min_participants);
  const daysLeft = groupBuyDaysLeft(gb.deadline, now.getTime());
  const discount = groupBuyDiscountPct(gb.price_per_unit_regular, gb.price_per_unit_group);
  const remaining = Math.max(0, gb.min_participants - joined);
  const imgSrc = gb.producer_image_url
    ? optimizeCloudinary(gb.producer_image_url, { aspectRatio: IMAGE_RATIOS.banner, width: 750 })
    : null;
  const [failedSrc, setFailedSrc] = useState(null);
  const showImg = imgSrc && failedSrc !== imgSrc;

  return (
    <Link
      href={`/group-buys/${gb.id}`}
      data-testid="group-buy-card"
      className={`group ${CARD_SURFACE} ${CARD_SURFACE_HOVER} flex flex-col focus-ring${wide ? " md:flex-row" : ""}`}
    >
      <OfferListMedia variant="cover" data-testid="group-buy-card-image" className={`bg-green-50${wide ? " md:w-1/2 md:shrink-0 md:aspect-auto md:min-h-[320px]" : ""}`}>
        {showImg ? (
          <Image
            src={imgSrc}
            alt=""
            fill
            sizes={wide ? "(max-width: 767px) calc(100vw - 32px), 500px" : "(max-width: 639px) calc(100vw - 32px), (max-width: 1023px) calc(50vw - 28px), 320px"}
            className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            onError={() => setFailedSrc(imgSrc)}
          />
        ) : (
          <div className="absolute inset-0 grid place-items-center" data-testid="group-buy-image-missing">
            <UsersThree size={48} weight="regular" className="text-primary/70" aria-hidden="true" />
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
      </OfferListMedia>

      <div className={`p-4 flex flex-col gap-2 flex-1${wide ? " md:p-8" : ""}`}>
        <p className="text-sm text-fg-muted">
          {[gb.producer_name, cityLabel(gb.city)].filter(Boolean).join(" · ")}
        </p>
        <Heading level={2} size={3} className="line-clamp-2" lang={hebrewLang(title)}>
          {title}
        </Heading>
        {/* MEH-2472: what is being bought. */}
        {/* MEH-4451: hidden when it only repeats the title. */}
        {distinctFrom(gb.product_name, title) && (
          <p className="text-sm text-text" data-testid="group-buy-product-name" lang={hebrewLang(gb.product_name)}>
            {gb.product_name}
          </p>
        )}

        {/* No forced direction: ₪ sits on the same side as in the struck price
            beside it and in the sentences around it (finding 17, 24/12). */}
        <div className="flex flex-wrap items-baseline gap-x-2 mt-1">
          <span className="text-2xl font-bold text-text">
            {formatPrice(gb.price_per_unit_group)}
          </span>
          <StruckPrice className="text-sm">{formatPrice(gb.price_per_unit_regular)}</StruckPrice>
          {gb.unit && <span className="text-xs text-fg-muted">{t("unit_prefix", { unit: gb.unit })}</span>}
        </div>

        <div className="mt-1">
          <div className="w-full bg-border rounded-full h-2.5 overflow-hidden">
            <div className="h-2.5 rounded-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1.5 text-sm font-medium text-text" data-testid="group-buy-progress-line">
            {/* MEH-3289 · MEH-3588: from the minimum on, the count alone —
                «5 מתוך 5» read as «full» (see detail page). */}
            {joined >= gb.min_participants
              ? t("progress_joined", { commits: joined })
              : funded || remaining === 0
              ? t("progress_label", { commits: joined, min: gb.min_participants })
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
                <span className="line-clamp-2">{keepNumbersWhole(note)}</span>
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
/** One group fills the row, two share it; from three up the usual columns. */
const GRID_BY_COUNT = /** @type {Record<number, string>} */ ({ 1: "", 2: "sm:grid-cols-2" });

/** One or two OPEN group buys, with no search typed, get «how to hear about
 * the next one» beside them (review 15/12, Baymard: a short list needs a next
 * step). Not under a search (the next one would not match it) and not on the
 * funded / fulfilled tabs (those are history, not a wait). */
export function showFewGroupBuysHint({ status, query, count }) {
  return status === "open" && !query.trim() && count > 0 && count < 3;
}

export default function GroupBuysClient({ initialItems = null, initialCounts = null, initialBusinesses = null, serverSupply = null }) {
  const t = useTranslations("group_buys.list");
  const cityLabel = useCityLabel();
  const tSearch = useTranslations("search.offer_scope");
  const tFilters = useTranslations("filters");
  const tErr = useTranslations();
  // MEH-2233: the server's list is the first paint for its own query (status
  // «open», no city), then refreshed quietly (no skeleton): the HTML can be up
  // to a minute old, and a Back from a group page replays the router's cached
  // copy. A failed refresh keeps the server's list on screen. Fixed at mount.
  const [initialList] = useState(() => (Array.isArray(initialItems) ? initialItems : null));
  const [city, setCity] = useState("");
  const [locationOpen, setLocationOpen] = useState(false);
  const submitCity = useCallback((value) => {
    const next = value.trim();
    setCity(next);
  }, []);
  // MEH-3736 → MEH-3857: the city the user saved on the site is offered as
  // the first option of the empty city field, not filled in after the load.
  // Filling it in changed the field and the chip row a moment after the first
  // paint (staging, iPhone, 25/11).
  const savedCity = useUserCityInRender();
  const [statusFilter, setStatusFilter] = useState("open");
  const savedCityOffered = useSavedCityOffer(savedCity, submitCity);
  const { query: searchQuery, setQuery: setSearchQuery, filter: searchRows, panelFor: searchPanelFor } = useScopedSearch("/group-buys");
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
  const statusChips = () => dropZeroChips({
    chips: [
      { key: "open", label: t("status_open") },
      { key: "funded", label: t("status_funded") },
      { key: "fulfilled", label: t("status_fulfilled") },
    ],
    counts: statusCounts,
    active: [statusFilter],
  });
  const renderStatus = () => (
    <ChipScrollRow
      variant="toggle"
      data-chip-gate="dropZeroChips" chips={statusChips()}
      activeKeys={statusKeys}
      onChipClick={setStatusFilter}
    />
  );
  // MEH-4467 (Sapir 27/12): inside the sheet a single choice looks the way the
  // rescue sheet's day does (PillChoice), not like the desktop row's chips.
  const renderSheetStatus = () => (
    <PillChoice
      hideLabel
      label={t("filter_status_label")}
      value={statusFilter}
      options={statusChips().map((chip) => ({ value: chip.key, label: chip.label }))}
      onChange={setStatusFilter}
      testId="group-buys-sheet-status"
    />
  );
  useEffect(() => {
    let live = true;
    // Counts track the submitted city only; keep the last counts while it
    // loads and drop a late response for an older choice.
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
  const items = useMemo(() => (Array.isArray(list.data) ? list.data : []), [list.data]);
  // MEH-863 F12: a failed read is its own state (retry), not the empty list —
  // unless rows are on screen (the server's list, MEH-2233).
  const error = Boolean(list.error) && list.data === undefined && !list.isValidating;
  // First answer for this query, or a retry after a failure.
  const loading = list.data === undefined && (!list.error || list.isValidating);
  const load = () => list.mutate();
  // After `items`: the scoped search filters the rows this read returned.
  const searchResults = useMemo(() => searchRows(items), [items, searchRows]);
  const { connected, open: filtersOpen, onClose: dismissFilters } = useMobileDiscoveryPanel({
    route: "/group-buys",
    ...searchPanelFor(loading || error || items.length > 0),
    scopeLabel: cityLabel(city) || undefined,
    locationLabel: cityLabel(city) || null, onLocation: () => setLocationOpen(true), savedCity: savedCityOffered,
    filterLabel: tFilters("button"),
    count: Number(statusFilter !== "open"),
  });

  return (
    <div>
      {/* MEH-3013: the hub's shared head — the same type and
          tab-row position as /events, /experiences and /rescue (it was a
          short centred hero here). Own H1/subtitle (Sapir 11/11). */}
      <HubShell
        active="groupBuys"
        title={t("hero_title")}
        subtitle={t("hero_subtitle")}
        help={(
          <details className="text-sm" data-testid="group-buys-info">
            <summary data-testid="group-buys-info-summary" className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md text-primary underline underline-offset-4 align-middle focus-ring [&::-webkit-details-marker]:hidden">
              <Info size={16} aria-hidden="true" className="shrink-0" data-testid="group-buys-info-symbol" />
              <span>{tSearch("group_how_it_works")}</span>
            </summary>
            <div className="max-w-lg rounded-lg border border-border bg-surface px-3 py-2 text-text">
              <p className="mb-1 text-fg-muted" data-testid="group-buys-status-hint">{t(`status_hint_${statusFilter}`)}</p>
              <HubFaqLink hub="groupBuys" variant="list" />
            </div>
          </details>
        )}
        serverSupply={serverSupply}
      />
      <LocationModal open={locationOpen} onClose={() => setLocationOpen(false)} savedCity={savedCity} currentCity={city}
        onSelectCity={(next) => { submitCity(next); setLocationOpen(false); }}
        onClearLocation={city ? () => submitCity("") : undefined} />

      <div className="max-w-5xl mx-auto px-4 pt-4 pb-16">
        {/* Keep the hub's desktop controls exactly where they were. On a phone
            with the shared Header the list only summarizes the applied scope. */}
        <div data-discovery-fallback="group-buys" className={connected ? "hidden md:block" : undefined}>
          {/* MEH-3080 (Sapir 15/12, «הכפתורים לא נראים מסודרים»): one desktop
              row, city then status, the shape of every discovery bar (city ·
              «סינון» · chips). Group buys has no «סינון» on desktop: the status
              is the only filter and it is on the row. */}
          <DiscoveryBar className="mb-3 flex flex-wrap" testId="group-buys-bar"
            slots={{ city: "w-full", chipRow: "w-full md:w-auto" }}
            city={<DiscoveryEntryRow city={city || null} showFulfillment={false}
              onPick={() => setLocationOpen(true)} testId="group-buys-bar-location" savedCity={savedCityOffered} chip />}
            chipRow={<div data-testid="group-buys-desktop-status">{renderStatus()}</div>} />
        </div>
        {(city || statusFilter !== "open") && (
          <div className="mb-2 flex flex-wrap gap-2 md:hidden" aria-live="polite" data-testid="group-buys-applied-scope">
            {city && <AppliedFilterPill label={cityLabel(city)} onRemove={() => submitCity("")} testId="group-buys-active-city" />}
            {statusFilter !== "open" && <AppliedFilterPill label={t(`status_${statusFilter}`)} onRemove={() => setStatusFilter("open")} testId="group-buys-active-status" />}
          </div>
        )}
        <FilterSheet
          open={filtersOpen}
          onClose={dismissFilters}
          chipState={statusKeys}
          data-chip-gate="none: the group status is gated separately and there are no business facets" chips={NO_BUSINESS_FACETS}
          resultCount={loading || error ? null : searchResults.length} resultKind="group_buys"
          onToggleChip={setStatusFilter}
          onClearAll={() => setStatusFilter("open")}
          beforeGroups={<>
            {/* MEH-3080 (Sapir 15/12): the city is picked in the top bar's city
                control only; the sheet keeps the status. */}
            <FilterSheetSection title={t("filter_status_label")}>
              {renderSheetStatus()}
            </FilterSheetSection>
          </>}
        />

        {searchQuery && <div className="mb-3" aria-live="polite"><AppliedFilterPill
          label={tSearch("active_query", { query: searchQuery })} onRemove={() => setSearchQuery("")}
          testId="group-buys-active-search" /></div>}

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
            <EmptyState quiet title={t("empty_title")} description={t("empty_subtitle")} headingLevel={2} />
            {/* MEH-3117: the way out — the group-buy alert (MEH-2828). */}
            <HubAlertHint kind="group_buys" align="start" cta={false} className="-mt-3 pb-8" />
            <EmptyPageBusinesses kind="season" initial={initialBusinesses} />
          </div>
        ) : searchResults.length === 0 ? (
          <OfferSearchNoMatch query={searchQuery} onClear={() => setSearchQuery("")} testId="group-buys-search-empty" />
        ) : (
          <>
          <div className={`grid gap-6 ${GRID_BY_COUNT[searchResults.length] ?? "sm:grid-cols-2 lg:grid-cols-3"}`} data-testid="group-buys-grid">
            {searchResults.map((gb) => (
              <GroupBuyCard key={gb.id} gb={gb} wide={searchResults.length === 1} />
            ))}
          </div>
            {/* Review 15/12: fewer than 3 results get the way to hear about the
                next one (Baymard «few results»: offer a next step). Since
                24/12 under the cards, which now fill their row, and not in a
                dashed box beside them. */}
            {showFewGroupBuysHint({ status: statusFilter, query: searchQuery, count: searchResults.length }) && (
              <div className="mt-6" data-testid="group-buys-few-hint">
                <HubAlertHint kind="group_buys" align="start" />
              </div>
            )}
          </>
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
