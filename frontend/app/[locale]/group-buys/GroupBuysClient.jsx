// @ts-check
"use client";

import { distinctFrom } from "@/lib/distinct-text";
import HubFaqLink from "@/components/HubFaqLink"; // MEH-3949
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { ShoppingCart, Clock, MapPin, Truck, CalendarBlank, Info } from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import HubShell from "@/components/HubShell";
import api from "@/lib/api";
import Image from "next/image";
import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
// MEH-1140: canonical shekel format ("35₪") — one owner in lib/utils.
import { formatPrice } from "@/lib/utils";
import { groupBuyProgressPct, groupBuyDiscountPct } from "@/lib/group-buy-progress"; // MEH-2540, MEH-2544
import CitySearch from "@/components/CitySearch";
import OfferScopedSearch from "@/components/OfferScopedSearch";
import { groupBuySearchFields, offersMatching } from "@/lib/offer-search";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import { LocationCityShortcuts, scopedCityShortcuts } from "@/components/LocationQuickActions";
import FilterSheet from "@/components/FilterSheet";
import FilterSheetSection from "@/components/FilterSheetSection";
import { useMobileDiscoveryPanel } from "@/lib/mobile-discovery-toolbar";
import { useUserCity } from "@/lib/use-user-city"; // MEH-3736
import ChipScrollRow from "@/components/ChipScrollRow";
import { dropZeroChips } from "@/lib/chip-gate"; // MEH-3128
import { useShownAgain } from "@/lib/route-memory"; // MEH-2863
import { CountGroupBuysByStatusGroupBuysCountsGetResponse as StatusCountsOut } from "@/lib/generated/api.zod";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import HubAlertHint from "@/components/HubAlertHint";
import { SkeletonBlock } from "@/components/Skeleton";
import { parseNaiveUtc } from "@/lib/dates";
import StruckPrice from "@/components/ui/StruckPrice";
import OfferListMedia from "@/components/ui/OfferListMedia";
import { useNow } from "@/lib/use-israel-today";
import { pickupWindowText } from "@/lib/group-buy-pickup"; // MEH-3597

const NO_BUSINESS_FACETS = []; // The shared sheet contains only city and group status.

// MEH-3013: the hero photo is the hub's shared one (components/HubShell.jsx);
// this page's own MEH-797 photo retired so a tab switch never swaps images.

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
function GroupBuyCard({ gb }) {
  // The page already identifies the offer type; drop only a known prefix
  // with an explicit separator. Keep the seller’s stored title untouched.
  const title = stripGroupBuyPrefix(gb.title) || gb.title;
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
      <OfferListMedia variant="cover" data-testid="group-buy-card-image" className="bg-green-50">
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
          <span
            dir="ltr"
            data-testid="group-buy-discount"
            className="absolute top-3 start-3 bg-primary text-white text-sm font-bold px-2.5 py-1 rounded-full"
          >
            -{discount}%
          </span>
        )}
        {funded && (
          <span className="absolute top-3 end-3 bg-surface text-primary text-xs font-bold px-2.5 py-1 rounded-full">
            {t("funded_banner")}
          </span>
        )}
      </OfferListMedia>

      <div className="p-4 flex flex-col gap-2 flex-1">
        <p className="text-sm text-fg-muted">
          {[gb.producer_name, gb.city].filter(Boolean).join(" · ")}
        </p>
        <h2 className="font-headline-md text-lg font-bold text-text leading-snug line-clamp-2">
          {title}
        </h2>
        {/* MEH-2472: what is being bought. */}
        {/* MEH-4451: hidden when it only repeats the title. */}
        {distinctFrom(gb.product_name, title) && (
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
  const tSearch = useTranslations("search.offer_scope");
  const tFilters = useTranslations("filters");
  // Hub copy belongs to the shared navigation namespace, not a home shelf.
  const tNav = useTranslations("nav");
  const tErr = useTranslations();
  // MEH-2233: the server's list is the first paint, for the first load only,
  // which is always status «open» with no city. It is then refreshed quietly
  // (no skeleton): the HTML can be up to a minute old, and a Back from a group
  // page replays the router's cached copy, whose counts may be out of date.
  // Every later load fetches as before. The values are fixed at mount (state);
  // the ref only marks the seed used, in the effect below (a ref read during
  // render breaks react-hooks/refs).
  const [initialList] = useState(() => (Array.isArray(initialItems) ? initialItems : null));
  const seed = useRef(initialList);
  const shownAgain = useShownAgain(); // MEH-2863
  const [items, setItems] = useState(() => initialList ?? []);
  const [loading, setLoading] = useState(() => !initialList);
  const [error, setError] = useState(false);
  const [city, setCity] = useState("");
  const [cityDraft, setCityDraft] = useState("");
  const changeCityDraft = useCallback((value) => {
    setCityDraft(value);
    // Clearing is itself an explicit change; don't wait for another Enter.
    if (value === "") setCity("");
  }, []);
  const submitCity = useCallback((value) => {
    // CitySearch supplies the selected value in this event, before its onChange
    // update is reflected in state.
    const next = value.trim();
    setCityDraft(next);
    setCity(next);
  }, []);
  // MEH-3736 → MEH-3857: the city the user saved on the site is offered as
  // the first option of the empty city field, not filled in after the load.
  // Filling it in changed the field and the chip row a moment after the first
  // paint (staging, iPhone, 25/11).
  const { city: savedCity } = useUserCity();
  const [statusFilter, setStatusFilter] = useState("open");
  const [searchQuery, setSearchQuery] = useState("");
  const searchResults = useMemo(() => offersMatching(items, searchQuery, groupBuySearchFields), [items, searchQuery]);
  const { connected, open: filtersOpen, onClose: dismissFilters } = useMobileDiscoveryPanel({
    route: "/group-buys",
    searchLabel: tSearch("groups_label"),
    scopedSearch: ({ close, searchSite }) => <OfferScopedSearch initialQuery={searchQuery}
      label={tSearch("groups_label")} placeholder={tSearch("groups_placeholder")}
      searchSite={searchSite} onCommit={(query) => { setSearchQuery(query); close(); }} />,
    scopeLabel: city || undefined,
    filterLabel: tFilters("button"),
    count: Number(Boolean(city)) + Number(statusFilter !== "open"),
  });
  const closeFilters = useCallback(() => {
    dismissFilters();
    setCityDraft(city);
  }, [city, dismissFilters]);
  const wasFiltersOpen = useRef(false);
  useEffect(() => {
    if (wasFiltersOpen.current && !filtersOpen) setCityDraft(city);
    wasFiltersOpen.current = filtersOpen;
  }, [filtersOpen, city]);
  const resetFilters = () => {
    submitCity("");
    setStatusFilter("open");
  };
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
  const renderCitySearch = (id, className = "") => (
    <CitySearch
      id={id}
      label={tHub("filter_city_label")}
      value={cityDraft}
      onChange={changeCityDraft}
      onSubmit={submitCity}
      suggestion={savedCity}
      placeholder={tHub("filter_city_placeholder")}
      className={className}
    />
  );
  const renderStatus = () => (
    <ChipScrollRow
      variant="toggle"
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
      onChipClick={setStatusFilter}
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

  // MEH-3736: only the latest list request may write. A late all-cities
  // response must not replace a submitted city's list.
  const lastLoad = useRef(0);
  const load = async ({ quiet = false } = {}) => {
    const id = ++lastLoad.current;
    if (!quiet) setLoading(true);
    setError(false);
    try {
      const params = { status: statusFilter };
      if (city) params.city = city;
      const r = await api.get("/group-buys", { params });
      if (id !== lastLoad.current) return;
      setItems(r.data);
    } catch {
      if (id !== lastLoad.current) return;
      if (quiet) return; // the server's list stays on screen
      // MEH-863 F12: surface the failure (error state + retry) instead of
      // swallowing it into the empty state (MEH-325 silent-except pattern).
      setError(true);
      setItems([]);
    } finally {
      if (id === lastLoad.current) setLoading(false);
    }
  };

  useEffect(() => {
    const first = seed.current;
    seed.current = null; // one use only
    // MEH-2863: the same filters again = the page was kept alive and shown
    // again (Back); the list on screen is hers, so no skeleton. Not after a
    // failed load: a quiet load would swap the error for the empty state.
    const again = shownAgain(`${city}|${statusFilter}`) && !error;
    // MEH-2233: seeded → refresh without the skeleton and keep the seed on failure.
    load({ quiet: again || Boolean(first && !city && statusFilter === "open") });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, statusFilter]);

  return (
    <div>
      {/* MEH-3013: the hub's shared head — the same photo hero, type and
          tab-row position as /events, /experiences and /rescue (it was a
          short centred hero here). Own H1/subtitle (Sapir
          11/11); the eyebrow is the hub's existing one. */}
      <HubShell
        active="groupBuys"
        eyebrow={tNav("hub_near_home")}
        title={t("hero_title")}
        subtitle={t("hero_subtitle")}
        subtitleAction={(
          <details className="inline text-sm" data-testid="group-buys-info">
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 rounded-md text-background underline underline-offset-4 align-middle focus-ring [&::-webkit-details-marker]:hidden">
              <Info size={16} aria-hidden="true" className="shrink-0" data-testid="group-buys-info-symbol" />
              <span className="whitespace-nowrap">{tSearch("group_how_it_works")}</span>
            </summary>
            <div className="max-w-lg rounded-lg border border-border bg-surface px-3 py-2 text-text">
              <p className="mb-1 text-fg-muted" data-testid="group-buys-status-hint">{t(`status_hint_${statusFilter}`)}</p>
              <HubFaqLink hub="groupBuys" variant="list" />
            </div>
          </details>
        )}
        serverSupply={serverSupply}
      />

      <div className="max-w-5xl mx-auto px-4 pt-4 pb-16">
        {/* Keep the hub's desktop controls exactly where they were. On a phone
            with the shared Header the list only summarizes the applied scope. */}
        <div data-discovery-fallback="group-buys" className={connected ? "hidden md:block" : undefined}>
          <div className="flex items-center gap-2 md:gap-3">
            {renderCitySearch("group-buys-city", "flex-1 md:max-w-xs")}
          </div>
          <div className="pt-3 mb-3" data-testid="group-buys-desktop-status">{renderStatus()}</div>
        </div>
        {(city || statusFilter !== "open") && (
          <div className="mb-2 flex flex-wrap gap-2 md:hidden" aria-live="polite" data-testid="group-buys-applied-scope">
            {city && <AppliedFilterPill label={city} onRemove={() => submitCity("")} testId="group-buys-active-city" />}
            {statusFilter !== "open" && <AppliedFilterPill label={t(`status_${statusFilter}`)} onRemove={() => setStatusFilter("open")} testId="group-buys-active-status" />}
          </div>
        )}
        <FilterSheet
          open={filtersOpen}
          onClose={closeFilters}
          chipState={statusKeys}
          chips={NO_BUSINESS_FACETS}
          resultCount={null}
          onToggleChip={setStatusFilter}
          onClearAll={resetFilters}
          beforeGroups={
            <div role="presentation"
              onKeyDown={(event) => {
                // Dismiss the city list first; the next Escape closes the sheet.
                if (event.key === "Escape" && event.target instanceof HTMLInputElement
                  && event.target.getAttribute("aria-expanded") === "true") {
                  event.stopPropagation();
                }
              }}
            >
              <FilterSheetSection title={tHub("filter_city_label")}>
                {renderCitySearch("group-buys-city-mobile")}
                {!cityDraft && <LocationCityShortcuts onPick={submitCity}
                  cities={scopedCityShortcuts(!loading && !error ? items.map((offer) => offer.city) : [], savedCity)} />}
              </FilterSheetSection>
              <FilterSheetSection title={t("filter_status_label")}>
                {renderStatus()}
              </FilterSheetSection>
            </div>
          }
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
            <EmptyState icon={ShoppingCart} circle size="md" title={t("empty_title")} description={t("empty_subtitle")} headingLevel={2} />
            {/* MEH-3117: the way out — the group-buy alert (MEH-2828). */}
            <HubAlertHint kind="group_buys" className="-mt-6 pb-12" />
          </div>
        ) : searchResults.length === 0 ? (
          <div className="py-8 text-sm text-fg-muted" role="status" data-testid="group-buys-search-empty">
            {tSearch("no_match", { query: searchQuery })}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {searchResults.map((gb) => (
              <GroupBuyCard key={gb.id} gb={gb} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
