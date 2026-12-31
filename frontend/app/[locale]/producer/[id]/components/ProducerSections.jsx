// @ts-check
import RescueSection from "@/components/rescue/RescueSection";
import dynamic from "next/dynamic";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { useEffect, useCallback, useRef, useState } from "react";
import { useHydrated, useUrlSearch } from "@/lib/use-client-store";
import Image from "next/image";
import { Link as LocaleLink, usePathname } from "@/i18n/navigation"; // MEH-3691
import { CaretLeft, Info } from "@phosphor-icons/react";
import Seed from "@/components/brand/Seed";
import { seedColorFor } from "@/lib/brand-seeds";
import { useTranslations, useLocale } from "next-intl";
import { optimizeCloudinary } from "@/lib/cloudinary";
import ProductThumb from "@/components/ui/ProductThumb"; // MEH-4002
import ProductPhotoGrid, { cardAbovePhotos, photoGridFits, PHOTOS_PREVIEW_DESKTOP } from "./ProductPhotoGrid";
import ProductStampLine from "@/components/public/ProductStampLine"; // MEH-4254
// MEH-1140: canonical shekel format — amount then ₪ ("35₪"), one owner in lib/utils.
import { hasNumericPrice } from "@/lib/product-price";
import { isPriceLabel, priceLabelText } from "@/lib/utils";
import ProductPrice from "@/components/ProductPrice";  // MEH-2936
import { badgeIcon } from "@/lib/chip-icons";
import { formatDate } from "@/lib/format-date";
import { useBusinessChatEntry } from "./BusinessChatPrompt";
import BusinessQuickFind from "./BusinessQuickFind";
import { useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import BusinessQuestions from "./BusinessQuestions";
import { signatureProductOf } from "@/lib/signature-product";
// MEH-788: scroll-reveal on the description + similar sections (not LCP/gallery).
import DirectoryDisclaimer from "@/components/DirectoryDisclaimer";
// MEH-1306: owner-only per-section pencil → deep-links into the edit
// accordion. Self-gating (0 DOM for non-owners), mounted unconditionally.
import OwnerSectionEditLink from "@/components/OwnerSectionEditLink";
// MEH-1334 chunk 3: "מאחורי העסק" — data-gated owner card (Z4).
import AboutSection from "./AboutSection";
import BusinessInfo from "./BusinessInfo";
import OwnerCard from "./OwnerCard";
import { infoRowsOf } from "../lib/info-rows";
import { revealSection } from "../lib/reveal-section";
import useIsraelToday from "@/lib/use-israel-today";
import TestimonialShots from "./TestimonialShots"; // MEH-4271
import ProducerActivities from "./ProducerActivities";
import { MenuFailed } from "@/components/public/OrderErrors";
import ProducerPosts from "./ProducerPosts"; // MEH-4569
// MEH-1875: the weekly order-window schedule as a headed Info block. Lives in
// OrderWindowStrip.jsx beside OrderWindowCtaNote (ContactCard's consumer).
import RecipeCard from "@/components/public/RecipeCard";
// MEH-1901: the full product detail (long description, per-product diet flags)
// as an overlay — no route, no marketplace.
import { productDietKeys } from "@/lib/product-diet-keys";
// MEH-4467: both overlays leave the page bundle. The product sheet mounts
// only after a tap, so its code loads then; the report dialog is always
// mounted closed, so its chunk loads after hydration.
// REUSES: frontend/app/[locale]/producer/[id]/ProducerDetail.jsx:44 (OrderSheet)
const ProductSheet = dynamic(windowChunk(() => import("@/components/public/ProductSheet"), "ProductSheet"), { ssr: false, loading: WindowLoading });
import CustomRequestRow from "@/components/public/CustomRequestRow"; // MEH-4389
import RowOrderControl from "@/components/public/RowOrderControl";  // MEH-3617
import { variantNamesLine, variantsOf } from "@/lib/product-variants";  // MEH-3617
import MostOrderedMark from "@/components/public/MostOrderedMark";
import ProductWeekdaysLine from "@/components/public/ProductWeekdaysLine"; // MEH-3618
import { shekelsText } from "@/lib/product-orders";
import { rowEstimateAgorot, rowEstimateKey, sharedEstimateKeys } from "@/lib/order-cart";
import ProductGroupChips, { POPULAR, UNGROUPED } from "@/components/public/ProductGroupChips";
import { ProductSearchEmpty, ProductSearchField } from "@/components/public/ProductSearch";
import { usePreviewMode } from "@/lib/preview-mode";
import { POPULAR_MIN, SEARCH_FROM, isMostOrdered, mostOrderedIds, popularProducts, visibleProducts } from "@/lib/product-menu-filter";
import { chipGroups, hasUngrouped, orderProducts } from "@/lib/product-display-order";
import ReportButton from "@/components/ReportButton";
// MEH-1460: the "טעות בפרטים?" correction link relocated here from
// ContactCard — its modal/email logic (v1, MEH-1443) is unchanged.
const ReportInfoModal = dynamic(windowChunk(() => import("@/components/ReportInfoModal"), "ReportInfoModal"), { ssr: false, loading: WindowLoading });
import ReviewsSection from "@/components/ReviewsSection";
// MEH-1490: quiet live-fetch Google-rating line — renders below (and detached
// from) the native reviews block, only for producers an admin mapped.
import GoogleRatingLine from "@/components/GoogleRatingLine";
import CardRail from "@/components/ui/CardRail";
import SectionHeading from "@/components/ui/SectionHeading";
import ShowMore from "@/components/ui/ShowMore";
import { allergensDeclared } from "@/lib/allergens"; // MEH-3585
import Pressable from "@/components/ui/Pressable";
import { hebrewLang } from "@/lib/hebrew-lang";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";
import { trackItemClick } from "@/lib/item-clicks"; // MEH-4623

// MEH-1901: the signature card's outer element. A <button> when the free-text
// top_product_name matched a real product row (so there is a sheet to open),
// an inert <div> otherwise. Same classes either way — the card looks identical;
// only its interactivity is conditional, which is the honest rendering of
// "signatureProduct may be null" (see the MEH-1233 B4 note on the derivation).
// MEH-2592 C: a medium feature card — a 112px photo (144px on md+), a soft gold
// border, rounder corners. Sapir rejected a full-width photo as too big (30/10).
// MEH-3021: how many product rows a long list shows before «הצגת כל N
// המוצרים» — 6 on the phone, 8 from md (two columns × 4). The signature
// product is outside the count and always shows.
const PRODUCTS_PREVIEW_MOBILE = 6;
const PRODUCTS_PREVIEW_DESKTOP = 8;

// Sapir 29/12: a row's photo, in px so 200% text does not grow it. Wider where
// products can be ordered: − n + is 112px and lies on it with 4px around.
// In a very narrow row (200% text on a phone) it shrinks and the control drops
// under the row, photo or not.
const ROW_PHOTO = { px: 96, box: "size-[96px]" };
const ROW_PHOTO_ORDER = { px: 120, box: "size-[120px] [@container_order-row_(max-width:14rem)]:size-[80px]" };
const CONTROL_NARROW = "[@container_order-row_(max-width:14rem)]:static [@container_order-row_(max-width:14rem)]:translate-y-0 [@container_order-row_(max-width:14rem)]:w-fit [@container_order-row_(max-width:14rem)]:pb-2";
const CONTROL_BESIDE = `absolute end-0 top-1/2 -translate-y-1/2 ${CONTROL_NARROW}`;
const CONTROL_ON_PHOTO = `pointer-events-none ${CONTROL_BESIDE} size-[120px] [@container_order-row_(max-width:14rem)]:h-auto [@container_order-row_(max-width:14rem)]:px-0 p-1 flex items-end justify-end`;

/** The photo box of a row, or null when it has no photo or the photo failed. */
function rowPhoto(product, failedPhotos, canOrder) {
  if (!product.image_url || failedPhotos.includes(product.image_url)) return null;
  return canOrder ? ROW_PHOTO_ORDER : ROW_PHOTO;
}

/** How a row's button is laid out: with the order control beside its text, over its photo, or alone. */
function rowLayoutClass({ orderable, photo, desktopOnly }) {
  if (orderable) return photo ? "grow flex" : "grow flex pe-32 [@container_order-row_(max-width:14rem)]:pe-0";
  return desktopOnly ? "hidden md:flex" : "flex";
}

const SIGNATURE_SHELL_CLASS =
  "mb-5 flex flex-wrap items-center gap-4 bg-surface-card border border-accent/40 rounded-2xl p-3.5 shadow-sm";

function SignatureShell({ product, onOpen, children }) {
  if (!product) {
    return <div className={SIGNATURE_SHELL_CLASS}>{children}</div>;
  }
  return (
    <Pressable
      type="button"
      onClick={() => onOpen(product)}
      data-testid="signature-product-trigger"
      className={`${SIGNATURE_SHELL_CLASS} w-full text-start transition-colors hover:bg-primary/[0.03] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40`}
    >
      {children}
    </Pressable>
  );
}

// PR #3974 (Sapir 31/10): the listing card shows «צמחוני +4», and the page
// never said WHICH products carry them. Each product names its own flags —
// icon + the same label as the sheet (MEH-2584 icon+word). Renders nothing for
// a product with no flags (or no product at all, e.g. a free-text signature).
function ProductDietPills({ product, t }) {
  const keys = productDietKeys(product);
  if (keys.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1 mt-1.5" data-testid="product-row-diet">
      {keys.map((key) => (
        <li
          key={key}
          className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-fg-muted"
        >
          <span aria-hidden="true" className="inline-flex">{badgeIcon(key, 12)}</span>
          {t(`producer.detail.sections.products.diet.${key}`)}
        </li>
      ))}
    </ul>
  );
}

// Right under its tab, 12px of the gap are inside the section (ProductsHeading),
// so «להזמנה» does not scroll the first card up against the tab line.
const productsGap = (namedByTab) => (namedByTab ? "mt-2 lg:mt-3" : "mt-6 lg:mt-12");

// Sapir 28/12: the tab right above already says «מוצרים», so the heading is
// for screen readers only.
function ProductsHeading({ namedByTab, producerId }) {
  const t = useTranslations();
  return (
    <div className={`flex items-center gap-2 ${namedByTab ? "pt-3" : "mb-4"}`}>
      <SectionHeading size="content" className={namedByTab ? "sr-only" : ""}>{t("producer.detail.sections.products.heading")}</SectionHeading>
      <OwnerSectionEditLink producerId={producerId} anchor="products" sectionKey="products" />
    </div>
  );
}

// MEH-4821: a chip that shows the very same products as «הכל» is no choice.
const isPopularAChoice = (popular, all) => popular.length >= POPULAR_MIN && popular.length < all.length;

/**
 * The middle of the main column. MEH-2592 set the order; since 22/12 (Sapir)
 * the products lead, and since 23/12 the practical facts follow them: updates →
 * products → praise + questions → delivery, hours and getting there
 * (BusinessInfo) → about + owner → reviews → events + experiences → group buys
 * (ProducerActivities) → rescue bags → recipes → fine print (disclaimer, report, last-updated). The similar /
 * nearby rows moved out to <OtherBusinesses>, which ProducerDetail renders
 * full width below both columns. The signature product (top_product_name / price_range)
 * moved OUT of ProducerHeader to the top of the products section here.
 *
 * The events list (and its show-all state) moved to ProducerActivities
 * (MEH #2659), merged with experiences. The reviews section mounts with the
 * page and fetches once in view (MEH-3819; it used to mount only near the
 * screen, via the retired useLazyReviews).
 */
export default function ProducerSections({
  producer,
  events,
  experiences,
  groupBuys,
  recipes = [],
  isOwner = false,
  onReviewsTotalChange,
  initialReviewsPage = null,
  orderCart = null,
  onOpenOrder,
  ownerTakesOrders = false,
}) {
  // The products section, so «הצגת פחות» can scroll back to its top. The
  // anchor-nav finds every section by id (MEH-1207), so no other section
  // needs a ref.
  const productsSectionRef = useRef(/** @type {HTMLElement | null} */ (null));
  const t = useTranslations();
  const locale = useLocale();
  const route = usePathname();
  const inPreview = usePreviewMode();
  const finderEnabled = !inPreview && producer.status === "approved";
  const infoIds = new Set(infoRowsOf(producer, useIsraelToday()).map((row) => row.id));
  // MEH-1460: "report wrong info" modal — moved from ContactCard so the
  // correction link lives in the page-end meta block, not the CTA card.
  const [reportOpen, setReportOpen] = useState(false);
  // MEH-1901: whether a product's detail sheet is open. The sheet is an
  // overlay, not a route — one piece of state, no URL surface.
  // MEH-2045: that state is now the POSITION in the rendered product list, not
  // the product object. prev/next is meaningless without knowing where you
  // are, and keeping the position here (rather than a second copy inside the
  // sheet) leaves ProductSheet fully prop-derived. null = closed.
  const [openIndex, setOpenIndex] = useState(null);
  // MEH-3021: whether a long product list is expanded past its first rows.
  const [showAllProducts, setShowAllProducts] = useState(false);
  // Photos that did not load: their rows look like a product without one.
  const [failedPhotos, setFailedPhotos] = useState(/** @type {string[]} */ ([]));
  // MEH-3055: the visitor's group filter — null = «הכל».
  const [activeGroup, setActiveGroup] = useState(null);
  // MEH-4572: the visitor's product search ("" = none).
  const [productQuery, setProductQuery] = useState("");
  // MEH-591: producer recipes (chunk 4/4). The backend already filters to
  // published+approved, so an empty array means "no recipes to show" and the
  // section hides entirely (silent empty, per spec). MEH-3836: read with the
  // page's other lists (hooks/useProducerActivities.js) and passed in, so the
  // section is there in the first paint instead of landing above the reviews.

  // MEH-1855: price_range is the ONLY price-label field. Chunk 1 read it
  // first with a fallback to the legacy alias; chunk 2 dropped the alias
  // column (revision 9849fab1637a), so there is nothing to fall back to.
  // PR #3971: a digit-less label («₪₪») is not a price — it neither renders
  // nor, on its own, makes the signature block appear.
  const producerPriceLabel = isPriceLabel(producer.price_range) ? priceLabelText(producer.price_range) : null;
  const hasSignature = !!(producer.top_product_name || producerPriceLabel);
  // MEH-1233 B4: the signature product (top_product_name) is a free-text DB
  // label. When it names a product that ALSO has a grid entry, feature that
  // entry's photo in the highlight and DROP it from the grid below (fixes the
  // MEH-1146 chunk B duplicate — C4). Exact name match only; a free-text label
  // with no matching product just renders name + price on the leaf placeholder.
  // MEH-2137 chunk 3: id first, name as the fallback — same ordering and same
  // reasoning as the dashboard matcher (ProductsSection.jsx). Under the name
  // match `.find()` returned whichever duplicate came first in the array, so
  // two products sharing a name made the featured slot depend on row order.
  // The name branch stays live for producers whose backfill left the FK NULL.
  //
  // The fallback is gated on `top_product_id == null` — NOT on the id lookup
  // failing. Those are different conditions and an `||` chain conflates them:
  // when the id is SET but its product is gone (deleted), `||` would fall
  // through to the name and feature a *surviving* product that happens to
  // share the deleted one's `top_product_name` — reintroducing exactly the
  // wrong-row bug this chunk exists to kill, on the surface where a buyer
  // sees it. The dashboard's `isTopProduct` already reads `!= null` and marks
  // nothing in that case; this now agrees with it, so a row featured here is
  // still exactly a row marked there. (Reviewer finding on PR #3048.)
  const signatureProduct = signatureProductOf(producer);
  const signatureImg = signatureProduct?.image_url
    ? optimizeCloudinary(signatureProduct.image_url, { aspectRatio: "1:1", width: 320 })
    : null;
  // MEH-3021 / MEH-3055: the order is lib/product-display-order.js — the owner's
  // order when she set one, else photos first; grouped products laid out
  // group by group. The signature product stays out of the grid.
  const productGroups = producer.product_groups || [];
  /** @type {Array<import("@/lib/product-display-order").OrderedProduct & { name?: string, description?: string, price_min?: number | null, price_max?: number | null, price_range?: string | null }>} */
  const gridUnsorted = signatureProduct
    ? (producer.products || []).filter((p) => p.id !== signatureProduct.id)
    : producer.products || [];
  const gridAll = orderProducts(gridUnsorted, productGroups);
  // MEH-4467: a list with no photo at all is text rows, with no letter squares.
  const anyPhoto = (producer.products || []).some((p) => p.image_url);
  // MEH-3666: «המוצר המוביל» needs something to lead. With no other product
  // beside the signature card, the card stays and only the eyebrow goes.
  const showSignatureLabel = gridAll.length > 0;
  // MEH-3055: chips only when 2+ groups actually hold products (Etsy shows its
  // sections as filters; one group is no choice at all). Counted over the GRID
  // (signature product excluded): a group whose only product is the signature
  // card would be a chip that empties the list.
  const filterGroups = chipGroups(gridUnsorted, productGroups);
  const showGroupChips = filterGroups.length >= 2;
  const liveGroupIds = new Set(productGroups.map((g) => g.id));
  // MEH-4572: «הכי מוזמנים» from the page payload (first frame, rule 44),
  // only when 2+ of them are in the grid; it brings the chip row on its own.
  const popular = popularProducts(gridAll, producer.popular_product_ids);
  const mostOrdered = mostOrderedIds(producer.products ?? [], producer.popular_product_ids); // MEH-4863
  const showPopular = isPopularAChoice(popular, gridAll);
  const showChips = showGroupChips || showPopular;
  const showSearch = !finderEnabled && gridAll.length >= SEARCH_FROM;
  const gridProducts = visibleProducts(gridAll, {
    active: showChips ? activeGroup : null,
    popular,
    groupIds: liveGroupIds,
    query: showSearch ? productQuery : "",
    popularId: POPULAR,
    ungroupedId: UNGROUPED,
  });
  const searchFoundNothing = showSearch && gridProducts.length === 0 && productQuery.trim() !== "";
  // MEH-3021: a long list collapses to 6 rows on the phone, 8 from md (two
  // columns × 4). Up to 8 rows there is no button and everything shows, on
  // both — one threshold, so a list never collapses on one screen size only.
  // Sapir 23/12: photos instead of rows, only when every product has one.
  const photoGrid = photoGridFits(producer.products);
  const signatureCard = photoGrid ? cardAbovePhotos(producer, signatureProduct, producerPriceLabel) : hasSignature;
  const collapsible = gridProducts.length > (photoGrid ? PHOTOS_PREVIEW_DESKTOP : PRODUCTS_PREVIEW_DESKTOP);
  const productsCollapsed = collapsible && !showAllProducts;

  // MEH-2045: the list the sheet pages through — the same products this section
  // renders, in the order it renders them: the signature highlight first (which
  // is exactly the case where MEH-1233 B4 deduped it out of the grid), then the
  // grid rows. Same SET as producer.products, but the VISUAL order, so "next"
  // moves the way the page reads instead of the way the API happened to sort.
  const sheetProducts = signatureProduct
    ? [signatureProduct, ...gridProducts]
    : gridProducts;
  const sheetTotal = sheetProducts.length;
  const openProduct = openIndex == null ? null : sheetProducts[openIndex] || null;

  // Both triggers resolve the position from the product itself rather than from
  // a hand-computed offset, so the signature card's index stays correct without
  // the two call sites each knowing that it sits at 0.
  //
  // Deliberately NOT a useCallback: `sheetProducts` is a fresh array on every
  // render, so a memo keyed on it would be recomputed every render anyway —
  // it would read as stability while providing none. The three handlers below
  // ARE memoized, because for them it does something.
  const openSheetFor = (product) => {
    const i = sheetProducts.findIndex((p) => p.id === product.id);
    // -1 is unreachable from the two call sites below (both iterate this very
    // list). If it ever happens the list moved under an open sheet, and closing
    // beats silently showing whatever now sits at position 0.
    setOpenIndex(i >= 0 ? i : null);
  };
  const openFoundProduct = (product) => {
    const catalogue = signatureProduct ? [signatureProduct, ...gridAll] : gridAll;
    const index = catalogue.findIndex((item) => item.id === product.id);
    if (index < 0) return;
    setActiveGroup(null);
    setProductQuery("");
    setOpenIndex(index);
  };
  const assistant = useBusinessChatEntry(producer, finderEnabled ? signatureProduct : null);
  useMobileDiscoveryToolbar({
    route: route ?? "/",
    enabled: Boolean(route && finderEnabled),
    searchLabel: finderEnabled ? t("chat.business.find_label") : undefined,
    askBusiness: (from) => assistant.open(undefined, from),
    scopedSearch: ({ close, searchSite }) => {
      const afterClose = (action) => {
        close();
        // Let the first focus trap release before opening a product/chat dialog.
        requestAnimationFrame(action);
      };
      return <BusinessQuickFind key={producer.id} producer={producer}
        onProduct={(item) => afterClose(() => openFoundProduct(item))}
        onAsk={(question) => afterClose(() => assistant.open(question, "search"))}
        onSection={(id) => afterClose(() => revealSection(id))}
        searchSite={searchSite} prompts={[]}
        // Read here: the header that draws the finder has only the root messages.
        pageLabels={{ hours: t("opening_hours.heading"), clear: t("producer.detail.sections.products.search_clear") }}
        flags={{
          delivery: infoIds.has("section-delivery"),
          location: infoIds.has("section-location"),
          hours: infoIds.has("section-business-hours"),
          products: (producer.products?.length ?? 0) > 0 || hasSignature,
          about: !!producer.description,
        }} />;
    },
  });
  // MEH-4623: the owner's «מה מעניין אצלכם» counts every product whose sheet
  // the visitor sees: opened from the list, paged to with prev/next, or
  // opened by a `?product=` link. lib/item-clicks sends each once per load.
  const openProductId = openIndex === null ? null : sheetProducts[openIndex]?.id ?? null;
  useEffect(() => {
    if (openProductId) trackItemClick(producer?.id, { kind: "product", item: openProductId });
  }, [openProductId, producer?.id]);
  // Stable identities on purpose: ProductSheet's modal effect depends on
  // `onClose`, and that effect moves focus and re-captures the
  // previously-focused element every time it runs. An inline arrow would hand
  // it a fresh identity on every parent render, so paging would re-run it and
  // pull focus off the chevron the reader is clicking.
  // The setter is listed so the React Compiler keeps this memoization (it is
  // stable, so the identities do not change).
  const closeSheet = useCallback(() => setOpenIndex(null), [setOpenIndex]);
  const goPrevProduct = useCallback(() => setOpenIndex((i) => (i > 0 ? i - 1 : i)), [setOpenIndex]);
  const goNextProduct = useCallback(
    () => setOpenIndex((i) => (i < sheetTotal - 1 ? i + 1 : i)),
    [setOpenIndex, sheetTotal],
  );

  // PR #3972: a deep link `?product=<id>` (the recipe page's product rows)
  // opens that product's sheet on arrival. Read once per producer from
  // window.location — not useSearchParams, which would force a Suspense
  // boundary onto a server-rendered page for a one-shot read. An id that
  // matches nothing opens nothing (the page just loads normally).
  // MEH-3055: keyed on the UNFILTERED list (signature + every grid row), so
  // tapping a group chip — which changes the visible list but never removes
  // `?product=` from the URL — does not re-open the sheet. The deep link also
  // clears any chip, so its product is always in the list it opens into.
  const productIds = (signatureProduct ? [signatureProduct, ...gridAll] : gridAll)
    .map((p) => p.id)
    .join(",");
  // MEH-4467: read during render once the page is hydrated (the server and the
  // hydration draw no `?product=`, as the effect this replaced did), latched
  // per product set, so no effect sets state.
  const hydrated = useHydrated();
  const urlSearch = useUrlSearch();
  const [deepLinkReadFor, setDeepLinkReadFor] = useState(/** @type {string | null} */ (null));
  if (hydrated && deepLinkReadFor !== productIds) {
    setDeepLinkReadFor(productIds);
    const wanted = new URLSearchParams(urlSearch).get("product");
    const i = wanted ? productIds.split(",").indexOf(wanted) : -1;
    if (i >= 0) {
      setActiveGroup(null);
      // MEH-3021: a deep link to a product that sits in the collapsed part of
      // the list opens the list too, so closing the sheet lands next to it.
      const gridPos = signatureProduct ? i - 1 : i;
      if (gridPos >= PRODUCTS_PREVIEW_MOBILE) setShowAllProducts(true);
      setOpenIndex(i);
    }
  }

  // MEH-1463: when the signature product was deduped out of the grid and
  // the producer-level price_range (MEH-1855: the single price-label field)
  // is not set, surface the matched product's own price/description on the
  // highlight card so the info the dedup removed isn't lost.
  // PR #3971: the product's OWN price now wins over the business-level
  // price_range («מחיר התחלתי»). MEH-1463 had it the other way, which put a
  // business-wide label on one product's card while the sheet for that same
  // product showed its real price (Sapir 31/10: card «₪₪», sheet 32₪). The
  // business label is the fallback for a free-text signature with no priced
  // product. Numeric price → canonical formatPriceRange (MEH-1140) with
  // dir="ltr" bidi isolation; free-text labels are DATA (MEH-1305 F) rendered
  // in natural direction.
  const signatureNumericPrice = signatureProduct ? hasNumericPrice(signatureProduct) : false;
  // MEH-3973: a signature that IS a product row with no price and no
  // business-wide label says «מחיר בפנייה», like its grid row and its sheet,
  // instead of no price line at all.
  const signatureFreeTextPrice = signatureNumericPrice
    ? null
    : (isPriceLabel(signatureProduct?.price_range) ? priceLabelText(signatureProduct.price_range) : null) ||
      producerPriceLabel ||
      (signatureProduct ? t("product_price.varies") : null);
  // With an update between the tabs and the products, the heading is seen again.
  const namedByTab = !producer.posts?.length;
  // Said once when two or more share it (Sapir 28/12), and after the list:
  // nothing to read stands between «מוצרים» and the products (27/12).
  const sharedEstimates = sharedEstimateKeys(
    (producer.products ?? []).flatMap((/** @type {any} */ p) => orderCart?.byId.get(String(p.id)) ?? []),
  );
  const photoCard = { orderCart, onOpen: openSheetFor, producerId: producer.id, inPreview, mostOrdered, sharedEstimates };

  return (
    <>
      {/* MEH-4569: «עדכונים מבית העסק» — the newest update above the products,
          older ones folded. Self-gates: nothing when there are none. */}
      <ProducerPosts posts={producer.posts} />

      {/* Products (premium only) + the signature product at the top.
          MEH-1146 chunk B: the section also renders when only the signature
          product exists (no product entries) so the moved-out header
          signature never vanishes. */}
      {(producer.products?.length > 0 || hasSignature) && (
        <section id="section-products" className={`${productsGap(namedByTab)} focus:outline-none scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))] ${showChips ? "[--list-bar-h:4.5rem]" : ""}`} ref={productsSectionRef}>
          {/* MEH-1306: owner pencil beside the heading → #products card. */}
          <ProductsHeading namedByTab={namedByTab} producerId={producer.id} />
          {orderCart?.failed && <MenuFailed onRetry={orderCart.reload} />}

          {/* Signature product — moved from ProducerHeader (MEH-1146 chunk B).
              MEH-1233 B4: rendered as a real highlight CARD (thumbnail + name +
              price_range) on the lighter surface-card token, not the
              page-cream `bg-background` box that read as an empty wide row when
              only the name was present. price_range is a free-text DB
              label (NOT routed through formatPrice per MEH-1140 — data, not a
              numeric amount). The photo comes from the matching grid product
              when one exists (that product is deduped out of the grid below);
              otherwise the canonical leaf placeholder (MEH-1138). */}
          {/* MEH-1901: the signature card opens the same sheet as a grid row —
              but ONLY when top_product_name matched a real product row
              (signatureProduct). A free-text label with no matching product has
              no description, no diet flags and no id, so there is nothing for a
              sheet to show; it stays the static card it has always been rather
              than opening an empty overlay. */}
          {signatureCard && (
            <SignatureShell
              product={signatureProduct}
              onOpen={openSheetFor}
            >
              <div className="relative w-28 h-28 md:w-36 md:h-36 flex-shrink-0 rounded-xl overflow-hidden bg-background">
                {signatureImg ? (
                  <Image
                    src={signatureImg}
                    alt="" // MEH-3271: inside a button whose visible text already names it
                    fill
                    className="object-cover"
                    sizes="(min-width: 768px) 144px, 112px"
                  />
                ) : (
                  // MEH-2833 (seed layer): sand + one seed in the business's own
                  // colour, no text (the product name sits beside it).
                  <div
                    className="w-full h-full bg-background-alt flex items-center justify-center"
                    aria-hidden="true"
                    data-testid="signature-image-missing"
                  >
                    <Seed color={seedColorFor(producer.id).fill} size={40} rotate={-36} highlight />
                  </div>
                )}
              </div>
              {/* Beside the photo; under it when large text leaves no room (200%). */}
              <div className="min-w-0 flex-1 basis-24">
                {/* MEH-1463: accent eyebrow so the card reads as "the signature
                    product", not just a bigger unlabeled row. */}
                {showSignatureLabel && (
                  <p className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-accent/10 px-2.5 max-[359px]:gap-1 max-[359px]:px-2 py-0.5 text-compact font-bold text-gold-deep">
                    {t("producer.detail.sections.products.signature_label")}
                  </p>
                )}
                {producer.top_product_name && (
                  <p className="mt-1.5 font-headline-md text-lg font-bold leading-snug text-text" lang={hebrewLang(producer.top_product_name)}><bdi>{producer.top_product_name}</bdi></p>
                )}
                <ProductWeekdaysLine product={signatureProduct} />{/* MEH-3618 */}
                {/* MEH-1463: description fallback from the deduped grid product. */}
                {signatureProduct?.description && (
                  <p className="max-w-read text-sm text-fg-muted mt-0.5 line-clamp-2" lang={hebrewLang(signatureProduct.description)}><bdi>{keepNumbersWhole(signatureProduct.description)}</bdi></p>
                )}
                {signatureProduct && <ProductStampLine product={signatureProduct} variant="row" />}{/* MEH-4254 */}
                {signatureNumericPrice ? (
                  <p className="text-text font-bold mt-2"><ProductPrice product={signatureProduct} /></p>
                ) : signatureFreeTextPrice ? (
                  <p className="text-text font-bold mt-2">{signatureFreeTextPrice}</p>
                ) : null}
                <ProductDietPills product={signatureProduct} t={t} />
              </div>
              {/* Forward chevron points LEFT in RTL — same convention as
                  ReviewExcerpt.jsx:86. Only when the card actually opens. */}
              {signatureProduct && (
                <CaretLeft size={14} className="ltr:rotate-180 ms-auto shrink-0 text-fg-muted" aria-hidden="true" />
              )}
            </SignatureShell>
          )}

          {photoGrid && signatureProduct && (
            <ProductPhotoGrid
              {...photoCard}
              lead={signatureProduct}
              eyebrow={showSignatureLabel ? t("producer.detail.sections.products.signature_label") : null}
              leadFallbackPrice={signatureFreeTextPrice}
              className="mb-5"
            />
          )}

          {/* MEH-1168 P2: compact product ROWS (approved 1b anatomy), replacing
              the giant image-first cards. Each row = name/price, and a square photo at
              the inline end when there is one (29/12), hairline-separated.
              Desktop lays the rows out in two columns (fixes the old 2+1
              asymmetric card grid). Prices via formatPriceRange (MEH-1140) with
              dir="ltr" bidi isolation (regression baseline:
              qa-artifacts/MEH-1168-p1/price-cell-zoom.webp). */}
          {showSearch && (
            <ProductSearchField
              query={productQuery}
              onChange={(next) => {
                setProductQuery(next);
                setShowAllProducts(false);
              }}
            />
          )}
          {showChips && (
            <ProductGroupChips
              groups={showGroupChips ? filterGroups : []}
              withUngrouped={showGroupChips && hasUngrouped(gridUnsorted, productGroups)}
              withPopular={showPopular}
              active={activeGroup}
              onChange={(id) => {
                setActiveGroup(id);
                setShowAllProducts(false);
              }}
            />
          )}
          {/* Sapir 22/12: no «אפשר להזמין באתר» line here (it was MEH-3216
              stage 5b, MEH-4467's auto-confirm mark): «להזמנה», «הוספה» and the
              order bar already say it, as on Wolt and Etsy. «אישור אוטומטי» is
              told in the order sheet (AutoConfirmNote). */}
          {searchFoundNothing && (
            <ProductSearchEmpty query={productQuery} onClear={() => setProductQuery("")} />
          )}
          {/* MEH-3691 (04/12): the owner's own page has no cart; an order she
              took by phone is added in the dashboard (MEH-4200). */}
          {gridProducts.length > 0 && ownerTakesOrders && (
            <p className="text-sm text-fg-muted mb-3" data-testid="order-owner-line">
              {t("producer.detail.order_cart.owner_line")}{" "}
              <LocaleLink href="/producer/dashboard/orders/new" className="text-primary font-semibold underline">
                {t("producer.detail.order_cart.owner_link")}
              </LocaleLink>
            </p>
          )}
          {gridProducts.length > 0 && photoGrid && (
            <ProductPhotoGrid {...photoCard} products={gridProducts} collapsed={productsCollapsed} phoneCount={PRODUCTS_PREVIEW_MOBILE} alone={producer.products.length === 1} />
          )}
          {gridProducts.length > 0 && !photoGrid && (
            <div className="grid grid-cols-1 md:grid-cols-2 md:gap-x-6 border-t border-border">
              {(productsCollapsed ? gridProducts.slice(0, PRODUCTS_PREVIEW_DESKTOP) : gridProducts).map((product, idx) => {
                // MEH-3021: rows 7–8 exist for the desktop preview only.
                const desktopOnly = productsCollapsed && idx >= PRODUCTS_PREVIEW_MOBILE;
                // MEH-1305 F: numeric prices go through the canonical
                // formatPriceRange (MEH-1140) and are bidi-isolated; a free-text
                // price_range is DATA (MEH-1140 — never reformatted, except a
                // bare number or range, MEH-3076 priceLabelText) and renders
                // in the natural direction, since forcing dir="ltr" corrupts a
                // Hebrew-bearing label like "מ-30₪" / "30₪ לחבילה".
                const numericPrice = hasNumericPrice(product);
                // MEH-2924 / MEH-3973: no price at all = «מחיר בפנייה».
                const freeTextPrice = numericPrice
                  ? null
                  : priceLabelText(product.price_range) || t("product_price.varies");
                // MEH-3216 stage 5b: the product as the order menu has it, or
                // undefined when this business takes no orders or did not open
                // this product for ordering. Only then does the row get «הוספה».
                const orderable = orderCart?.byId.get(String(product.id));
                // Sapir 29/12: the photo stands at the row's inline end and only
                // where there is one, so the names share one line and no letter
                // square fills the gap. «+» then lies on it, as in the photo grid.
                const photo = rowPhoto(product, failedPhotos, producer.takes_site_orders || orderCart?.byId.size);
                const row = (
                  // MEH-1901: the row is the trigger for the product sheet, so
                  // it is a real <button> (keyboard + AT reachable), not a div
                  // with a click handler. min-h-[96px] already clears the 44px
                  // tap-target floor. MEH-3271: no aria-label — its accessible
                  // name is its visible text (name, price, description), so a
                  // voice-control user can say what they see (WCAG 2.5.3;
                  // «פרטים על X» replaced all of it, axe 4.14 label-content-name-mismatch).
                  <Pressable
                    key={orderable ? undefined : product.id}
                    type="button"
                    onClick={() => openSheetFor(product)}
                    data-testid="product-row"
                    className={`${rowLayoutClass({ orderable, photo, desktopOnly })} w-full text-start items-center gap-3 py-2 min-h-[96px] border-b border-border transition-colors hover:bg-primary/[0.03] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40`}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-text" lang={hebrewLang(product.name)}><bdi>{product.name}</bdi></p>
                      <MostOrderedMark show={isMostOrdered(mostOrdered, product.id, orderable)} />
                      <ProductWeekdaysLine product={product} />{/* MEH-3618 */}
                      {/* MEH-1901: the row clamp goes from one line to two. One
                          line was too little to judge whether the sheet is worth
                          opening; the full text now lives in the sheet either
                          way. (Worded without the old class name on purpose —
                          the ticket's verification greps the repo for it.) */}
                      {product.description && (
                        <p className="max-w-read text-sm text-fg-muted mt-0.5 line-clamp-2" lang={hebrewLang(product.description)}><bdi>{keepNumbersWhole(product.description)}</bdi></p>
                      )}
                      {/* MEH-3617: the sizes or flavours, by name. */}
                      {variantsOf(product).length > 0 && (
                        <p className="text-xs text-fg-muted mt-0.5" data-testid="product-variant-names">{variantNamesLine(product)}</p>
                      )}
                      {/* MEH-4254: «על האריזה: בהשגחת X», only once admin approved the stamp. */}
                      <ProductStampLine product={product} variant="row" />
                      {/* Same price cell/position for every card. MEH-1168 P1:
                          the ₪-suffixed numeric amount is bidi-isolated so RTL
                          flow can't render "35₪" as "₪35". */}
                      {numericPrice && (
                        <p className="text-text font-medium mt-2"><ProductPrice product={product} /></p>
                      )}
                      {freeTextPrice && (
                        <p className="text-text font-medium mt-2">{freeTextPrice}</p>
                      )}
                      {/* PR #3974 (Sapir 31/10): the card on the listing shows
                          «צמחוני +4», and the page never said WHICH products
                          carry them. Each row now names its own flags — icon +
                          the same label as the sheet (MEH-2584 icon+word). */}
                      <ProductDietPills product={product} t={t} />
                      {orderable && typeof rowEstimateAgorot(orderable) === "number" && !sharedEstimates.includes(rowEstimateKey(orderable)) && (
                        <p className="text-xs text-fg-muted mt-1" data-testid="order-estimate">
                          {t(rowEstimateKey(orderable), { price: shekelsText(rowEstimateAgorot(orderable)) })}
                        </p>
                      )}
                      {orderable?.contains_alcohol && (
                        <p className="text-xs text-fg-muted mt-1" data-testid="order-alcohol">
                          {t("producer.detail.order_cart.alcohol")}
                        </p>
                      )}
                    </div>
                    {photo && <ProductThumb src={product.image_url} name={product.name} px={photo.px} className={`${photo.box} rounded-md`} decorative onFail={() => setFailedPhotos((urls) => [...urls, product.image_url])} />}
                    {/* Forward chevron points LEFT in RTL (ReviewExcerpt.jsx:86).
                        Only in a list with no photo at all and no «הוספה»: beside
                        photos it would stand in their column. */}
                    {!orderable && !anyPhoto && <CaretLeft size={14} className="ltr:rotate-180 shrink-0 text-fg-muted" aria-hidden="true" />}
                  </Pressable>
                );
                if (!orderable) return row;
                // The stepper is the row button's sibling, laid over its
                // inline end (pe-32 keeps the text clear of it), because a
                // control inside a <button> cannot be reached. With enlarged
                // text the two do not fit side by side: it goes under the row.
                return (
                  <div key={product.id} className={`${desktopOnly ? "hidden md:flex" : "flex"} flex-col relative [container:order-row/inline-size]`} data-testid="product-order-row" {...(inPreview ? {} : { "data-cart-fly": "" })}>
                    {row}
                    <div className={photo ? CONTROL_ON_PHOTO : CONTROL_BESIDE}>
                      <div className="pointer-events-auto max-w-full">
                        <RowOrderControl
                          orderable={orderable}
                          picks={orderCart.picks}
                          onChange={orderCart.change}
                          onChoose={() => openSheetFor(product)}
                          producerId={producer.id}
                          onPhoto={Boolean(photo)}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {/* MEH-3021: same look as «הצגת כל האירועים» (ProducerActivities). */}
          {collapsible && (
            <ShowMore
              data-testid="products-toggle"
              expanded={showAllProducts}
              onClick={() => {
                if (showAllProducts) {
                  setShowAllProducts(false);
                  // Back to the top of the section, or the reader is left
                  // deep below a list that just got shorter.
                  productsSectionRef.current?.scrollIntoView({ block: "start" });
                } else {
                  setShowAllProducts(true);
                }
              }}
              className="mt-4"
              label={showAllProducts
                ? t("producer.detail.sections.products.show_less")
                : t("producer.detail.sections.products.show_all", {
                    // MEH-3055: with a chip on, «all N» means all N in that group;
                    // MEH-4572: with a search, all N it found.
                    count: (!showChips || activeGroup == null) && productQuery.trim() === ""
                      ? sheetTotal
                      : gridProducts.length,
                  })}
            />
          )}

          {sharedEstimates.map((key) => (
            <p key={key} className="text-xs text-fg-muted leading-relaxed max-w-read mt-3" data-testid="order-estimate-note">
              {t(`${key}_note`)}
            </p>
          ))}
          {/* MEH-3585: said ONCE for the list, not on every product sheet,
              and only while at least one product has no allergen answer.
              Sapir 27/12: after the list, with the other food notes, not
              under the heading: nothing stands between «מוצרים» and the
              products (ProducerSectionsMeh3585.test.jsx). */}
          {producer.products?.some((p) => !allergensDeclared(p)) && (
            <p className="text-xs text-fg-muted leading-relaxed max-w-read mt-3" data-testid="products-allergens-note">
              {t("producer.detail.sections.products.allergens_note")}
            </p>
          )}
          {/* PR #3974: the gluten production-facility sentence lives with the
              products it qualifies (was in the header, under the kashrut chip,
              where it read as a note about the whole business page). Same
              string and plain-text styling (MEH-1508 ch2: no badge/icon). The
              header keeps it only when there are no products to sit under. */}
          {producer.products?.length > 0 && producer.gluten_free_facility === "shared" && (
            <p className="text-xs text-fg-muted leading-relaxed max-w-read mt-3" data-testid="gluten-facility-shared">
              {t("producer.detail.header.gluten_facility.shared")}
            </p>
          )}
          {producer.products?.length > 0 && producer.gluten_free_facility === "dedicated" && (
            <p className="text-xs text-fg-muted leading-relaxed max-w-read mt-3" data-testid="gluten-facility-dedicated">
              {t("producer.detail.header.gluten_facility.dedicated")}
            </p>
          )}

          {/* MEH-4389: «משהו שלא ברשימה?» after the products (Sapir 07/12),
              only when the business takes custom requests; not on her own page. */}
          <CustomRequestRow producer={producer} menu={orderCart?.menu ?? null} hidden={isOwner} />

          {/* MEH-1901: mounted inside the products section, rendered only while
              a product is open. `position: fixed` + backdrop, so the DOM
              position has no bearing on where it paints. */}
          {/* MEH-2045: index/total/onPrev/onNext are the whole paging contract
              — the sheet stays prop-derived and owns no copy of the list. */}
          {openProduct && (
            <ProductSheet
              product={openProduct}
              producer={producer}
              index={openIndex}
              total={sheetTotal}
              listHasPhoto={sheetProducts.some((p) => Boolean(p.image_url))}
              onPrev={goPrevProduct}
              onNext={goNextProduct}
              onClose={closeSheet}
              order={orderCart?.menu ? {
                orderable: orderCart.byId.get(String(openProduct.id)) ?? null,
                picks: orderCart.picks,
                onChange: orderCart.change,
                count: orderCart.count,
                totalAgorot: orderCart.totalAgorot,
                // One sheet at a time: the product closes, the order opens.
                onOpenOrder: () => {
                  closeSheet();
                  onOpenOrder?.();
                },
              } : null}
              menuPending={Boolean(orderCart?.pending)}
            />
          )}
        </section>
      )}

      {/* MEH-4389: a business with no product list can still take custom
          requests (a cake made to order): the row then stands on its own here. */}
      {!(producer.products?.length > 0 || hasSignature) && (
        <CustomRequestRow producer={producer} menu={orderCart?.menu ?? null} hidden={isOwner} />
      )}

      {/* MEH-4271: approved praise screenshots, right after «מוצרים» (Sapir
          09/12): next to the choice to order, and away from «ביקורות» so
          they are not read as reviews. */}
      <TestimonialShots images={producer.testimonial_images} />

      {/* MEH-3489: the way into the site chat, scoped to this business — a
          block in the page, not a floating button (MEH-1168). Sapir 20/11:
          right after «מוצרים», where most questions come up; Google Maps puts
          «Ask» in the top action row, so the entry belongs high. MEH-4410
          (Sapir 07/12): «שאלות נפוצות» joined it here, one question block —
          it used to sit apart, under «משלוחים». BusinessChatPlacement.test.js
          holds the order. */}
      <BusinessQuestions producer={producer} signatureProduct={signatureProduct} />

      {/* The practical facts, before the business's own story (Sapir 23/12):
          delivery, pickup, hours and getting there as one list of rows. Until
          then they closed the page, five to six phone screens down (MEH-2592
          had put the reviews ahead of them). */}
      <BusinessInfo
        producer={producer}
        underTabs={
          namedByTab && !(producer.products?.length > 0 || hasSignature) &&
          producer.custom_request_lead_days == null && !producer.testimonial_images?.length
        }
      />

      {/* «אודות» comes after «מוצרים» (Sapir 22/12), below the praise and
          question blocks that sit right under «מוצרים» (MEH-4271, MEH-3489,
          MEH-4410) and the practical facts above. */}
      {producer.description && <AboutSection producer={producer} />}

      {/* MEH-2592: with a description the owner card is nested inside
          «אודות» above; without one there is no «אודות» to sit in, so it keeps
          its own section here, in the same place. Self-gates: null only when
          there is no contact_name, owner_bio or owner_photo_url (MEH-2471). */}
      {!producer.description && <OwnerCard producer={producer} />}

      {/* Reviews — IO-lazy: only mounts the fetch when the section
          scrolls within 300px of the viewport (saves ~300ms on 3G).
          MEH-1048: id="reviews" is the anchor target for the header trust
          strip; scroll-mt-24 offsets the landing so the heading isn't
          flush against the top. The wrapper always renders (it's the IO
          observation point), so the anchor is valid before reviews mount. */}
      <div
        id="reviews"
        // MEH-1168 P2: the anchor must clear BOTH the sticky header and the
        // section tab bar (which sticks below it). MEH-4547: desktop has the
        // tab bar too now, so one offset serves both widths.
        // MEH-1202: offset = live header height (`--chrome-top`) + the
        // tab-bar band, replacing the hardcoded 150px.
        // MEH-1207: the band is now the anchor-nav's LIVE height
        // (`--section-nav-h`, from globals.css, corrected by SectionAnchorNav).
        className="scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]"
      >
        {/* MEH-4050: the Google Maps rating card opens the reviews area,
            above our own block, in its own frame (was MEH-1490's muted
            sentence after it). Shares one request with the header chip;
            renders nothing for an unmapped or ineligible business. */}
        {producer.google_place_id && <GoogleRatingLine producerId={producer.id} />}
        {/* MEH-3819: mounted with the page, so its heading, summary and
            loading rows hold their place; it was mounted only near the screen
            (useLazyReviews), growing from nothing under a reader who landed
            on #reviews (≈ 0.4 CLS on a phone). MEH-3836: a business with
            reviews reads page 1 at mount, shared with the header quote; one
            with none reads only once the section is in view. */}
        <ReviewsSection
          producerId={producer.id}
          avgRating={producer.avg_rating ?? 0}
          reviewCount={producer.reviews_count ?? 0}
          isOwner={isOwner}
          onTotalChange={onReviewsTotalChange}
          producerName={producer.name}
          initialPage={initialReviewsPage}
        />
      </div>

      {/* Events + experiences (one list) and open group buys — MEH-2602,
          reshaped under MEH #2659. */}
      <ProducerActivities
        producerId={producer.id}
        events={events}
        experiences={experiences}
        groupBuys={groupBuys}
      />

      {/* MEH-3585 (Sapir 21/11): the rescue bag moved here from above
          «מוצרים». The catalogue — what this business always makes — comes
          first; dated offers come after it, and the bag sits right after the
          group buys (ProducerActivities ends with them), in the same card
          anatomy, so the page's two deals read as one family. Was MEH-2648's
          slot before products. Renders even with no catalogue. */}
      <RescueSection producer={producer} />

      {/* MEH-591: Producer recipes (chunk 4/4). Section is hidden entirely
          when the producer has no published+approved recipes — empty state
          is silent per spec. Anchor id matches the breadcrumb in
          RecipeDetail.jsx ("חזרה לדף בית העסק > מתכונים"). */}
      {producer.slug && recipes.length > 0 && (
        <section className="mt-12" id="recipes">
          <SectionHeading size="content" className="mb-4">
            {t("producer.detail.sections.recipes.cta")}
          </SectionHeading>
          {/* MEH-3006 (option B): phones — one sideways-scrolling strip of
              medium cards, bleeding to the screen edge so the next card peeks; same height for one recipe
              or many. From md the same one row, with arrows (CardRail). */}
          <CardRail data-testid="producer-recipes-grid" colClassName="auto-cols-[min(62%,240px)]">
            {recipes.map((r) => (
              <RecipeCard key={r.id} slug={producer.slug} recipe={r} />
            ))}
          </CardRail>
        </section>
      )}

      {/* MEH-2592: the page-end fine print — everything about THIS business
          ends here, before the other-businesses band (rendered by
          ProducerDetail, full width, below both columns). The disclaimer is
          legal copy and stays word for word (MEH-1548), only its container
          changed. MEH-2999 (Sapir chose option A, 12/11): a hairline above,
          an info icon beside the disclaimer, and the three meta items on ONE
          quiet row — last-updated · correction link · report (signed-in only)
          — instead of three stacked lines with a red report link. Order:
          disclaimer → that row. */}
      <div className="mt-12 border-t border-border pt-5" data-testid="producer-fine-print">
        {/* Directory-only disclaimer — required by Israeli consumer
            protection law. The seller bears legal responsibility for
            products and licensing; the platform is just a directory. */}
        <div className="flex items-start gap-2">
          <Info size={16} className="mt-0.5 shrink-0 text-fg-muted" aria-hidden="true" />
          <DirectoryDisclaimer />
        </div>
        <div
          className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-3 text-xs text-fg-muted"
          data-testid="producer-fine-print-meta"
        >
          {/* MEH-1291: last-updated freshness signal. Renders ONLY when a real
              edit has stamped producer.updated_at (nullable, no backfill), so
              untouched producers show nothing. Month-year granularity. */}
          {producer.updated_at && (
            <span>
              {t("producer.detail.last_updated", {
                date: formatDate(producer.updated_at, locale, "monthYear"),
              })}
              {/* the dot rides with its item, so a wrap never strands it */}
              <span aria-hidden="true" className="ms-2">·</span>
            </span>
          )}
          {/* MEH-1460: quiet "טעות בפרטים? עדכנו אותנו" correction link (opens
              the MEH-1443 email-only modal). */}
          <Pressable
            type="button"
            onClick={() => setReportOpen(true)}
            // MEH-3195: 44px to press on a 16px line. tap-area stays 44px at 200%
            // text; min-h-11 grew to 88 and reached into the line below it.
            className="tap-area underline hover:text-text transition"
          >
            {t("producer.detail.contact_card.report_info_link")}
          </Pressable>
          {/* Nothing for a guest on a preview, so it carries its own leading
              separator. */}
          <ReportButton producerId={producer.id} quiet />
        </div>
      </div>

      {reportOpen && (
        <ReportInfoModal
          open
          onClose={() => setReportOpen(false)}
          producerSlug={producer.slug || producer.id}
        />
      )}
    </>
  );
}
