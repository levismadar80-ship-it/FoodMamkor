// @ts-check
"use client";

import { useCallback, useState } from "react";
import LocationModal from "@/components/LocationModalLazy";
import HomeFulfillmentChoice from "@/components/HomeFulfillmentChoice";
import { useNoteChosenWay } from "@/lib/chosen-way";
import { discoveryFulfillmentMode } from "@/lib/filter-url";
import HomeHolidayShelf from "./HomeHolidayShelf";
import FridayDeliveryStrip, { FridayStripSkeleton } from "@/components/FridayDeliveryStrip";
import BackToTop from "@/components/BackToTop";
import HomeWhatsOn from "@/components/HomeWhatsOn";
import {
  HomeRecentlyViewed,
  HomeFavoritesStrip,
  HomeCTA,
} from "@/app/[locale]/home/HomeStaticBlocks";
import HomeFeaturedForPlace from "@/app/[locale]/home/HomeFeaturedForPlace";
import HomeReviewNudge from "@/app/[locale]/home/HomeReviewNudge";
import { HomeHero } from "@/app/[locale]/home/HomeHero";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";
import HomeSurpriseEntry from "@/app/[locale]/home/HomeSurpriseEntry";
import { seasonRowOf } from "@/app/[locale]/home/HomeSeasonalNow";
import HomeSeasonalRecipes from "@/app/[locale]/home/HomeSeasonalRecipes";
import { useHomePage } from "@/lib/use-home-page";
import { useFavoriteProducers } from "@/lib/use-favorite-producers";
import { useHomeOrders } from "@/lib/use-home-orders"; // MEH-4697
import { useHydrated } from "@/lib/use-client-store";
import HomeOpenCart from "@/app/[locale]/home/HomeOpenCart"; // Refs MEH-4069
import { HomeActiveOrderBar, HomeOrderAgainShelf } from "@/app/[locale]/home/HomeOrderAgain";

import RescueHomeModule from "@/components/rescue/RescueHomeModule";
// MEH-538 + MEH-604 + MEH-2850 C: the mini-map's SSR-disabled dynamic import
// and its Leaflet-free skeleton live in HomepageMiniMapLazy, which starts the
// import only when the visitor scrolls near the map.
import HomepageMiniMapLazy from "@/components/HomepageMiniMapLazy";

// MEH-1688: the standalone "newest businesses" section is GONE, and with it
// MEH-809's NEW_SECTION_MIN_PRODUCERS depth gate. MEH-809 hid the section on a
// thin catalog because the "last added" producers were the same businesses
// already in the grid above — a duplicate-content problem the gate could only
// suppress, never solve. Moving the signal onto the card removes the duplicate
// outright: the recency now rides the producer's own card as the "חדש" badge
// (lib/badges.js — days_since_created <= 30), so it is visible wherever that
// business appears and needs no second grid to carry it.
// DO NOT reintroduce a standalone recency section — the card badge is the
// single owner of this signal (MEH-1688).

/**
 * MEH-1832 chunk 1 — the client half of the homepage. This file is a MOVE of the
 * former app/[locale]/page.js: the body is unchanged. Only the signature and the
 * JSON-LD block moved. page.js is now a Server Component that fetches the
 * first-paint feed and renders this with `initialData`.
 */

export default function HomeClient({
  initialProducers = null,
  // MEH-3080: the server sends at most the page budget of rows
  // (lib/home-feed-budget.js); these are read off the whole list: how many
  // there are, the «היכרות» business, whether the rows are the whole catalog
  // (then they seed the catalog snapshot, MEH-4088) and the categories with
  // businesses.
  initialProducersTotal = null,
  initialFeatured = undefined,
  initialCatalogWhole = false,
  initialCategoryIds = null,
  ratingEnabled = false,
  initialCategories = null,
  // MEH-1287 chunk B: the seasonal rows, fetched by the server shell. Not part
  // of useHomePage's state — nothing on this page mutates the set, and the
  // module below hides itself when there are fewer than three of them.
  initialInSeason = null,
  initialSeasonalRecipes = null,
  // MEH-3860: the nationwide Friday-delivery list, fetched by the server shell
  // so the strip's first paint is its real cards (or nothing, when empty).
  initialFriday = null,
  // MEH-4063: /stats and the chip gate's counts, read by the server shell so
  // the trust band's numbers and the gated chips are in the first HTML.
  initialStats = null,
  initialChipGate = null,
  initialWhatsOn = null,
  initialHolidayShelf = null,
  locale = "he",
}) {
  const {
    producers, regionFallback, categories, filters, chips,
    visibleCount, producersLoading, geoLoading,
    recentlyViewed, recentlyViewedSettled, locationModalOpen, setLocationModalOpen,
    fridayMode, userCity,
    visibleProducers, hasMore, producersTotal, listParams,
    communityProducersCount,
    featuredProducer, geoFilter, geoActive, cityActive, daysActive, geoEmptyNotice, retryFeed,
    handleNearMe, handleWhen, handleClearDays, handleCitySelected, handleClearLocation,
    // MEH-1684: `scrollToProducers` is no longer destructured here — the hero's
    // filled "גלו בתי עסק" button was its only consumer on this page and the
    // search pill replaced it. The helper itself still lives in use-home-page
    // (it fires after a near-me / city apply); only the prop pass-through went.
    // MEH-2173: `navigateToChip` is no longer destructured here — the home
    // attribute row filters in place now, so the MEH-1774 deep-link hop has no
    // consumer on this page. The handler itself is kept in use-home-page (see
    // the note beside its export there); only the prop pass-through went, the
    // same way MEH-1684 dropped `scrollToProducers` from this list.
    handleRemoveChip, handleToggleChip, handleFulfillmentChange, handleClearChips, handleClearDelivery,
    filterSheetOpen, closeFilterSheet, toggleFilterSheet,
    handleClearCategory, handleCategorySelect, handleLoadMore,
  } = useHomePage({ initialProducers, initialCategories, initialStats, initialProducersTotal, initialFeatured });
  // Read during render (it decides what the dialog shows), so it is state.
  const [fromHero, setFromHero] = useState(false);
  const openDiscoveryLocation = useCallback(() => { setFromHero(true); setLocationModalOpen(true); }, [setLocationModalOpen]);
  const closeDiscoveryLocation = useCallback(() => { setFromHero(false); setLocationModalOpen(false); }, [setLocationModalOpen]);
  const fulfillment = discoveryFulfillmentMode(chips);
  // A city picked in the search bar filters in place, with no scroll to the list.
  const heroCityOptions = { scroll: false, intent: chips.has_delivery ? "delivery" : "nearby" };
  useNoteChosenWay(fulfillment);
  // MEH-2724: signed-in user's favorites → «המועדפים שלך».
  const favoriteProducers = useFavoriteProducers();
  const homeOrders = useHomeOrders();
  const hydrated = useHydrated();

  // MEH-879's banner single-slot (Friday strip > location banner) ended with
  // MEH-3080 (11/12): the location banner is gone, so the Friday strip no
  // longer reports whether it is showing.

  // The order of the sections below is ADR-046 (docs/decisions/ADR-046-home-section-order.md):
  // each one answers one visitor question, in the order the visitor asks it.
  // Moving a section means changing the ADR first; HomeSectionOrderAdr.test.js
  // fails when this file and the ADR's table disagree. The order is the DOM
  // order at every width: no CSS reorder (`order-last`, MEH-2635), held by
  // VisualOrderGuard.test.js.
  return (
    <div data-home-root="">
      {/* ADR-046 #2 hero: what the site is (title, value line) and the one
          trust line, so a new visitor understands it in seconds. */}
      <HomeHero locale={locale} discoveryEntry={{ city: cityActive, near: geoActive, loading: geoLoading, fulfillment,
        onPick: openDiscoveryLocation }} />

      {/* Not a section: the city picker dialog, opened by the location row
          above and by the day chip when no city is set (MEH-41). */}
      <LocationModal
        open={locationModalOpen}
        onClose={closeDiscoveryLocation}
        fulfillmentControl={fromHero ? <HomeFulfillmentChoice value={fulfillment} onChange={handleFulfillmentChange} /> : undefined}
        onSelectCity={(city) => handleCitySelected(city, fromHero ? heroCityOptions : undefined)}
        onNearMe={(options) => handleNearMe({ ...options, scroll: !fromHero })}
        savedCity={userCity}
        currentCity={cityActive || ""}
        onClearLocation={cityActive || geoActive ? handleClearLocation : undefined}
      />

      {/* ADR-046 #5 + #6: the category tiles (what the site sells, high on
          the page, Baymard) at the top of this section, then the businesses
          with their filters right on the list they change, and «עכשיו בעונה»
          as one row after the first eight. The heart of the page. */}
      <HomeProducersGrid
        locationControlProps={{
          geoLoading, geoActive, cityActive, userCity,
        }}
        onNearMe={handleNearMe}
        onSelectDayCity={(city) => handleCitySelected(city, { scroll: false })}
        producers={producers}
        producersLoading={producersLoading}
        visibleProducers={visibleProducers}
        hasMore={hasMore}
        producersTotal={producersTotal}
        listParams={listParams}
        visibleCount={visibleCount}
        filters={filters}
        data-chip-gate="none: HomeProducersGrid applies visibleAxisChips before rendering" chips={chips}
        categories={categories}
        onRemoveChip={handleRemoveChip}
        onToggleChip={handleToggleChip}
        onClearChips={handleClearChips}
        onClearDelivery={handleClearDelivery}
        onFulfillmentChange={handleFulfillmentChange}
        onPickLocation={openDiscoveryLocation}
        filterSheetOpen={filterSheetOpen}
        onToggleFilterSheet={toggleFilterSheet}
        onCloseFilterSheet={closeFilterSheet}
        onClearCategory={handleClearCategory}
        onCategorySelect={handleCategorySelect}
        onClearLocation={handleClearLocation}
        onLoadMore={handleLoadMore}
        initialChipGate={initialChipGate}
        catalogSeed={initialCatalogWhole ? initialProducers : null}
        initialCategoryIds={initialCategoryIds}
        ratingEnabled={ratingEnabled}
        geoActive={geoActive}
        cityActive={cityActive}
        daysActive={daysActive}
        onWhen={handleWhen}
        onClearDays={handleClearDays}
        geoEmptyNotice={geoEmptyNotice}
        retryFeed={retryFeed}
        regionFallback={regionFallback}
        inSeason={initialInSeason}
      />

      {/* ADR-046 #4a «הפתיעו אותי»: a round of cards to swipe, on its own page. */}
      <HomeSurpriseEntry />

      {/* ADR-046 #6a Friday strip: Thursday 18:00 to Friday 14:00 only
          (MEH-50), the businesses that still deliver for Shabbat, so it sits
          just after the main discovery list. MEH-3860: until the client knows
          (fridayMode === null: server HTML and hydration), a skeleton holds
          the slot and CSS shows it only in Friday mode (data-friday-mode, set
          before the first paint), so nothing moves. */}
      {Array.isArray(initialFriday) && initialFriday.length === 0 ? (
        // MEH-3860: the server found no Friday business. Nothing is drawn and
        // no slot is held; the strip still asks the API once Friday mode is
        // known, in case this cached page is older than a new one.
        fridayMode && <FridayDeliveryStrip city={userCity} initialProducers={initialFriday} />
      ) : fridayMode === null ? (
        <div data-friday-only="" data-testid="friday-delivery-slot">
          {Array.isArray(initialFriday) ? <FridayDeliveryStrip initialProducers={initialFriday} /> : <FridayStripSkeleton />}
        </div>
      ) : fridayMode && (
        <FridayDeliveryStrip city={userCity} initialProducers={initialFriday} />
      )}

      {/* ADR-046 #6b: a cart she started and did not send (Refs MEH-4069). */}
      <HomeOpenCart />

      {/* ADR-046 #6c «להזמין שוב» (MEH-4697): a buyer who ordered before mostly
          came to order again. Only for a signed-in buyer with a finished
          order; otherwise nothing, and no held space. */}
      <HomeOrderAgainShelf items={homeOrders.again} reserve={homeOrders.reserve} hydrated={hydrated} />

      {/* ADR-046 #6d «מה קורה» (MEH-2859): events, experiences, group buys and
          surprise baskets; hides when all four are empty. Right after the list
          (Sapir 28/12/2026): it is the only dated content on the page. Its
          rows come with the page; pictures wait until it nears the viewport
          (MEH-4110). */}
      <HomeWhatsOn initialSeed={initialWhatsOn} />

      {/* ADR-046 #6e: keep the personal shelves and Back behavior, but
          discovery must not wait for logged-in favorites or browsing history. */}
      <HomeFavoritesStrip items={favoriteProducers.items} reserve={favoriteProducers.reserve} />
      <HomeRecentlyViewed
        items={recentlyViewed}
        settled={recentlyViewedSettled && !favoriteProducers.reserve}
        elsewhere={favoriteProducers.idsAtLoad}
      />

      {/* ADR-046 #7 secondary content, AFTER the businesses so it never
          pushes them off the first screen. Each block hides itself when it has
          nothing to show. */}
      {/* Rescue bags (MEH-2648, Sapir 5/11 «אחרי בתי העסק»): null while the
          pilot is off, with no town, or with no bags today. */}
      <RescueHomeModule city={userCity} />

      {/* «הכירו את…» (MEH-542, MEH-2441 Sapir 27/10: under the businesses):
          the newest recommended business with a usable short description, or
          (MEH-4406) a weekly rotation of businesses with one and a photo; none
          → the section hides. No fictional content ever ships.
          22/12/2026: with a known place, one she can get food from.
          Before the map (Sapir 29/12/2026): something always stands between it
          and the green join band. */}
      <HomeFeaturedForPlace featured={featuredProducer} city={cityActive || userCity} geo={geoFilter} />

      {/* Mini-map (MEH-2747, Sapir 6/11): same place on phone and desktop, by
          DOM position. Never reorder sections with CSS: VisualOrderGuard.test.js
          fails on a new `order-*` / `*-reverse`. Leaflet loads only when the
          visitor scrolls near it (MEH-2850 C); the skeleton holds its height. */}
      <HomepageMiniMapLazy />

      {/* The holiday: its heading, its shelf of businesses (minus the ones the
          grid and «עכשיו בעונה» show) and its story line (MEH-3080 11/12,
          MEH-3993); each part hides alone. Then the season's recipes
          (MEH-4447). */}
      <HomeHolidayShelf
        seed={initialHolidayShelf}
        shownIds={visibleProducers.map((p) => p.id)}
        seasonIds={seasonRowOf(initialInSeason).map((p) => p.id)}
      />
      <HomeSeasonalRecipes recipes={initialSeasonalRecipes} />

      {/* «איך היה אצל X?» for a contact 2 to 14 days ago (MEH-4092). */}
      <HomeReviewNudge />

      <HomeCTA communityProducersCount={communityProducersCount} />

      {/* Not a section: floating back-to-top for the long scroll (MEH-1309),
          above the chat button. */}
      {/* Not a section: the «הזמנה פעילה» bar, fixed at the bottom of the
          screen while an order is running (MEH-4697). */}
      <HomeActiveOrderBar orders={homeOrders.active} />

      <BackToTop />
    </div>
  );
}
