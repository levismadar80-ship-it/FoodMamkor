// @ts-check
"use client";

import { acquireScrollLock } from "@/lib/scroll-lock";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import {
  WhatsappLogo,
  X,
  CaretLeft,
  CaretRight,
} from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";

import ProductWeekdaysLine from "@/components/public/ProductWeekdaysLine"; // MEH-3618
import { productDietKeys } from "@/lib/product-diet-keys"; // MEH-4467: lives in lib so the rows do not pull the sheet
import AlcoholWarning from "@/components/public/AlcoholWarning"; // MEH-3218
import ProductFacts from "@/components/public/ProductFacts";
import ProductStampLine from "@/components/public/ProductStampLine"; // MEH-4254
import Link from "@/components/ui/Link";
import Heading from "@/components/ui/Heading"; // MEH-3977
import { producerPath } from "@/lib/producer-path"; // MEH-3977
import ShareButton from "@/components/ShareButton";
import { usePreviewMode } from "@/lib/preview-mode";

import { optimizeCloudinary, IMAGE_RATIOS } from "@/lib/cloudinary";
import ProductPrice from "@/components/ProductPrice";  // MEH-2936
import NameUnitPrice from "@/components/public/NameUnitPrice";
import ProductOrderBlock from "@/components/public/ProductOrderBlock"; // MEH-4572 (was ProductVariantsBlock, MEH-3617)
import RestockControl from "@/components/public/RestockControl";  // MEH-4000 follow-up
import { ContactCircle, OpenOrderButton } from "@/components/public/OrderBar"; // MEH-4821
import RowOrderControl from "@/components/public/RowOrderControl"; // MEH-4692
import { addedInSheet } from "@/lib/dish-choice"; // MEH-4692
import { hasNumericPrice } from "@/lib/product-price";
import { pickedOf } from "@/lib/product-variants";
import { hasOptions } from "@/lib/dish-choice";
import { useDialogEscape } from "@/hooks/useDialogFocus";
import { keepTabInside } from "@/lib/tab-stops";
import {
  getWhatsAppHref,
  normalizePhone,
  priceLabelText,
  withReferralParams,
} from "@/lib/utils";
import {
  getPrimaryContactHref,
  getPrimaryContactLabel,
  getPrimaryMethod,
  isPrimaryExternal,
} from "@/lib/contact-method";
import { markWhatsAppClickedLocal, pingWhatsAppBeacon, trackPrimaryCtaClick } from "@/lib/contact-tracking";
import IconButton from "@/components/ui/IconButton";
import { hebrewLang } from "@/lib/hebrew-lang";
import ExternalLink from "@/components/ui/ExternalLink";
import Lightbox from "@/components/LazyLightbox"; // MEH-4467: the whole photo, on a tap
import Pressable from "@/components/ui/Pressable";
import { OVERLAY_ICON_FACE, OVERLAY_ICON_SIZE } from "@/components/ui/overlay-icon-button";
import { getCtaVariant } from "@/components/ContactCtaVariants"; // MEH-4147

/**
 * Module:   ProductSheet
 * Purpose:  MEH-1901 — the full detail of ONE product, as an overlay opened
 *           from the producer page's product grid row or signature card.
 *           `description` accepts 2000 chars but every public surface clamps
 *           it to one or two lines, so until now the full text was reachable
 *           from nowhere; the per-product diet flags (ProductOut.is_vegan &
 *           friends, MEH-293/1438) were collected and never rendered publicly
 *           at all. This is the surface that shows both.
 *           MEH-1916 replaced the hardcoded WhatsApp CTA with the producer's
 *           chosen primary_contact_method (lib/contact-method.js), so the sheet
 *           routes where she asked to be reached — and a producer with no phone
 *           no longer gets a sheet that ends in nothing.
 *           MEH-2045 added prev/next paging between the producer's products
 *           (chevrons + counter + arrow keys) so browsing no longer means
 *           closing and reopening the overlay per product. The sheet does NOT
 *           own the list or the position: ProducerSections passes `index` /
 *           `total` / `onPrev` / `onNext`, exactly as it already passes
 *           `product`. Visible controls only — swipe physics stays out
 *           (NN/g: gesture ambiguity in bottom sheets), same call MEH-1901 made.
 * Does NOT: own a route ("מגזין, לא marketplace" — overlay only, no
 *           /product/[id]), fetch anything (the product object arrives from
 *           the already-loaded producer payload), or render a gallery /
 *           swipe physics. No analytics beyond the WhatsApp beacon that every
 *           other WA CTA already fires.
 * Related:  frontend/components/Lightbox.jsx:26-64 (body scroll-lock + Escape
 *           + Tab trap + focus-to-close — the modal contract copied here),
 *           frontend/components/AccountSheet.jsx:43-70 (focus RETURN to the
 *           trigger via prevActive, which Lightbox omits),
 *           frontend/components/ProductsSection.jsx:662-673 (DeleteConfirmDialog
 *           — role="dialog" + aria-modal + bg-black/40 backdrop),
 *           frontend/app/[locale]/producer/[id]/components/ProducerSections.jsx
 *           (the only caller; owns which product is open).
 *
 * Deliberately NOT built on `ui/Popover`: that primitive anchors to a trigger
 * and re-clamps on scroll (MEH-1893 / MEH-2553). A product sheet is a modal —
 * `position: fixed` + backdrop + scroll-lock — so it is structurally immune to
 * the popover-travel class rather than depending on the clamp being right.
 *
 * z-product-sheet: above the sticky mobile CTA bar, the BottomNav pill, the
 * global header and the cookie banner (which covered the order button); below
 * the chat panel. Values: the token ledger in .claude/rules/rtl.md.
 */

import useBackCloses from "@/lib/use-back-closes";
import { isZoomTouch } from "@/lib/use-photo-swipe";
import useDragToClose from "@/lib/use-drag-to-close";
import { currentOpener, returnFocus } from "@/lib/opener";
import { languageOf } from "@/i18n/languages";

// MEH-1916: the sheet's CTA follows the channel the producer actually chose
// (primary_contact_method) instead of hardcoding WhatsApp. MEH-4147: icon +
// surface class come from the ONE map (components/ContactCtaVariants.jsx), the
// same one the contact card, the sticky bar and the order bar read. This file
// held its own copy, which drifted: an order form on the business's own website
// kept the receipt icon here, and instagram / facebook / external_order stayed
// a filled button after MEH-2813 made them outlined everywhere else.

// MEH-2045: the two chevrons and the close button are the same overlay control,
// so they share one class string — a contrast or hit-area change cannot drift
// between them. 44px (h-11 w-11) is the tap-target floor .claude/rules/rtl.md
// sets for this idiom; the close button already met it, and its inline copy of
// these classes was folded in here rather than left to drift.
//
// `transition-colors`, NOT the bare `transition` the close button carried.
// Tailwind's `transition` includes `transform`, and the chevrons change
// transform between the two image forks (`-translate-y-1/2` on the square,
// none on the short band) — so the bare form animated a 22px vertical SLIDE
// every time paging crossed a no-photo product. Measured, not theorised: the
// QA harness read the chevron 22px above its own computed offset while the
// transition was still in flight. The only transition this control ever wanted
// is the hover colour.
//
// MEH-4467: the drawn circle is OVERLAY_ICON_FACE, the one the share button
// beside them has, so the row is one style with a photo and without.
// `vw`: enlarged text must not push «הקודם» and «הבא» over each other (MEH-4467).
const OVERLAY_CONTROL_CLS =
  "group/ovl flex size-[min(2.75rem,15vw)] items-center justify-center rounded-full text-text transition-colors focus-visible:outline-none";

/** MEH-4821: the page's order bar, carried by the sheet that covers it: the
 *  contact circle and «open my order». Under the stepper when it replaces the
 *  contact link there, above it when there is no such link to replace. */
function SheetOrderRow({ order, producer, href, method, external, footerOrder, above }) {
  const t = useTranslations();
  const gap = above ? "mb-3 " : "mt-3 ";
  const label =
    method === "whatsapp"
      ? t("producer.detail.sections.products.sheet_cta")
      : getPrimaryContactLabel(producer, t);
  return (
    <div className={`${footerOrder ? gap : ""}flex gap-3`}>
      {href && (
        <ContactCircle
          producer={producer}
          testId="product-sheet-contact-circle"
          contact={{ method, href, label, external }}
        />
      )}
      <OpenOrderButton
        count={order.count}
        totalAgorot={order.totalAgorot}
        onOpen={order.onOpenOrder}
        testId="product-sheet-open-order"
        // A dish keeps its own filled «הוספה להזמנה» right above.
        variant={hasOptions(order.orderable) ? "outlined" : "primary"}
        className="min-w-0 flex-1"
      />
    </div>
  );
}

/** A question about the product, by its price: the WhatsApp link of a product
 *  that is ordered here and is not in the cart yet (MEH-4821). */
function AskAboutProduct({ show, href, method, producerId }) {
  const t = useTranslations();
  if (!show) return null;
  return (
    <ExternalLink
      href={href}
      newTab
      data-testid="product-sheet-contact-secondary"
      data-method={method}
      onClick={() => trackPrimaryCtaClick(producerId, method)}
      className="inline-flex min-h-touch items-center gap-2 text-sm text-primary text-link focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      <WhatsappLogo size={18} weight="fill" aria-hidden="true" />
      {t("producer.detail.sections.products.sheet_ask_wa")}
    </ExternalLink>
  );
}

/** MEH-3622: this page's address with `?product=<id>` — the route, the slug
 *  and the locale prefix stay whatever the visitor is on. */
export function productShareUrl(productId) {
  if (typeof window === "undefined") return undefined;
  const { origin, pathname } = window.location;
  return `${origin}${pathname}?product=${encodeURIComponent(productId)}`;
}

export default function ProductSheet({
  product,
  producer,
  onClose,
  // MEH-2045. Defaults describe the pre-MEH-2045 caller: one product, no paging.
  // A caller that passes neither `total` nor the handlers renders exactly the
  // sheet MEH-1901 shipped — no chevrons, no counter, no arrow-key listener.
  index = 0,
  total = 1,
  onPrev,
  onNext,
  // MEH-3617: the order cart's view of this product (menu row, picks, change)
  // when the business takes orders; null otherwise. Only read by the variants
  // block — a product with two or more variants is added from here.
  order = null,
  // MEH-4692: true while a business that takes site orders is still loading
  // its order menu; the footer then waits with the quiet contact link.
  menuPending = false,
  // Stable frame while paging: true when ANY product in the list the
  // sheet pages through has a photo. Then every product, photo or not, gets the
  // same 4:3 frame, so paging never resizes the picture (Instagram crops every
  // carousel slide to one ratio; Shopify Dawn uses one media ratio).
  // False (or a single product) keeps MEH-1901's short no-photo band.
  listHasPhoto = false,
}) {
  const t = useTranslations();
  // MEH-1524: the source line is defined once, under whatsapp.question_chips,
  // and every prefill that opens a chat with a specific business ends with it
  // on its own final line. Read from there rather than restating the string.
  const tChips = useTranslations("whatsapp.question_chips");
  // MEH-2045: `/en` really is LTR (i18n/languages.js), so the arrow-key mapping and the chevron GLYPHS both have to flip.
  // The chevron POSITIONS do not: they are logical (start-/end-) and mirror
  // themselves, same as Lightbox.jsx:209,218.
  const isRtl = languageOf(useLocale()).dir === "rtl";
  const isPreview = usePreviewMode(); // MEH-3622: no share button in the owner's preview
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  useBackCloses(true, onClose); // the phone's Back closes the product, not the page (Sapir 22/12)
  const scrollRef = useRef(null);
  const dragHandle = useDragToClose({ panelRef: dialogRef, onClose });
  // MEH-1976: the src whose load failed (Cloudinary 401, MEH-1925). Must sit
  // above the `if (!product) return null` below — hooks cannot be conditional.
  const [failedSrc, setFailedSrc] = useState(null);
  // MEH-4467: the photo here is cropped; a tap opens all of it. While it is
  // open the keys are the viewer's: Escape closes it and not the sheet too.
  const [zoomed, setZoomed] = useState(false);
  const zoomedRef = useRef(false);
  const zoomRef = useRef(null);
  const setZoom = (/** @type {boolean} */ on) => {
    zoomedRef.current = on;
    setZoomed(on);
    if (!on) zoomRef.current?.focus();
  };

  // MEH-2045. Paging is offered only when there is somewhere to page TO *and*
  // the caller wired the handlers — `total > 1` alone would render two dead
  // chevrons if a future caller passed the count and forgot the callbacks.
  // `Boolean(product)` matters only for the arrow-key listener: the chevrons
  // themselves live past the `if (!product) return null` below, but the effect
  // does not, so without it a null-product sheet would still answer the arrow
  // keys and page a dialog nobody can see.
  const canPage =
    Boolean(product) && total > 1 && typeof onPrev === "function" && typeof onNext === "function";
  // No loop, deliberately: at the first product "previous" is a dead end and
  // says so, rather than teleporting to the last one.
  const canPrev = canPage && index > 0;
  const canNext = canPage && index < total - 1;
  // MEH-2562: a chevron with nowhere to go is not rendered (it used to stay,
  // dimmed, and on product 1 of N it looked tappable — the hand went to it and
  // nothing happened). When the reader pages onto an end with the keyboard,
  // the chevron that had focus is the one that disappears, so focus moves to
  // its surviving twin instead of falling to <body> (outside the Tab trap).
  const prevRef = useRef(null);
  const nextRef = useRef(null);
  const pageFocus = useRef(null); // which chevron last held focus
  const touchRef = useRef(null);
  useEffect(() => {
    const active = document.activeElement;
    if (active && active !== document.body && dialogRef.current?.contains(active)) return;
    if (!canPage) return;
    if (!canNext && pageFocus.current === "next") prevRef.current?.focus();
    if (!canPrev && pageFocus.current === "prev") nextRef.current?.focus();
  }, [canPage, canPrev, canNext]);

  // MEH-2562: swipe pages too, mapped like the chevrons — in RTL "next" sits on
  // the visual left, so a finger moving right pulls it in; LTR mirrors. Only a
  // mostly-horizontal move of 50px+ counts, so scrolling the sheet never pages.
  const onTouchStart = (e) => {
    const p = e.touches[0];
    touchRef.current = isZoomTouch(e) ? null : { x: p.clientX, y: p.clientY };
  };
  const onTouchEnd = (e) => {
    const start = touchRef.current;
    touchRef.current = null;
    if (!start || !canPage) return;
    const p = e.changedTouches[0];
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) <= Math.abs(dy)) return;
    const forward = isRtl ? dx > 0 : dx < 0;
    if (forward && canNext) onNext();
    else if (!forward && canPrev) onPrev();
  };

  useDialogEscape(!zoomed, onClose); // from the first moment: the sheet loads on demand
  useEffect(() => {
    // Focus moves to the close button on open and RETURNS to whatever opened
    // the sheet on close (the grid row / signature card button).
    const opener = currentOpener();
    closeRef.current?.focus();
    const releaseScroll = acquireScrollLock(document.body);

    const onKey = (e) => {
      if (zoomedRef.current) return;
      if (e.key === "Tab") keepTabInside(e, dialogRef.current);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      releaseScroll();
      returnFocus(opener);
    };
  }, [onClose]);

  // MEH-2045: paging to a product whose description is one line, from one whose
  // description is forty, must not land the reader halfway down the new sheet.
  // Keyed on the product id rather than the index so it also fires if the same
  // position ever resolves to a different product.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [product?.id]);

  // MEH-2045: arrow-key paging lives in its OWN listener rather than being
  // folded into the modal effect above. That effect captures the opener and
  // moves focus every time it re-runs, so making it depend on `index` would
  // yank focus off the chevron the moment the user pages. This one only adds
  // and removes a listener, so re-running it per index change costs nothing.
  useEffect(() => {
    if (!canPage) return undefined;
    const onArrow = (e) => {
      if (zoomedRef.current || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      // In RTL, ArrowLeft advances and ArrowRight goes back — the same mapping
      // Lightbox.jsx:97-98 uses, and the one that matches which physical side
      // each logically-positioned chevron actually lands on. LTR is the mirror.
      const forward = isRtl ? e.key === "ArrowLeft" : e.key === "ArrowRight";
      if (forward && canNext) {
        e.preventDefault();
        onNext();
      } else if (!forward && canPrev) {
        e.preventDefault();
        onPrev();
      }
    };
    window.addEventListener("keydown", onArrow);
    return () => window.removeEventListener("keydown", onArrow);
  }, [canPage, canPrev, canNext, isRtl, onPrev, onNext]);

  if (!product) return null;

  const img = product.image_url
    ? optimizeCloudinary(product.image_url, {
        aspectRatio: IMAGE_RATIOS.card, // MEH-3021: 4:3, so a photo never fills the screen
        width: 640,
      })
    : null;
  // MEH-1976: derived during render, NOT via an effect — the state holds the
  // src that failed, so a new `img` makes this false with no reset needed.
  // (The hook itself lives above the `if (!product)` early return; declaring
  // it here would call it conditionally — react-hooks/rules-of-hooks.)
  const imgError = failedSrc !== null && failedSrc === img;
  const hasPhoto = Boolean(img) && !imgError;
  // Stable frame while paging: the full 4:3 frame for a photo, and for a
  // no-photo product too while paging through a list that has photos.
  const fullFrame = hasPhoto || (canPage && listHasPhoto);
  // MEH-4467: nothing in the list has a photo, so no grey band and no letter —
  // only the room the overlay controls need (more of it when there are arrows).
  const bare = !img && !listHasPhoto;

  // MEH-2045: WHERE the chevrons sit vertically depends on which image fork is
  // rendered, and this is a measured fix, not a preference.
  //
  // On the full square, `top-1/2 -translate-y-1/2` is the carousel idiom and
  // clears everything. On the MEH-1901 no-photo band (h-28 = 112px) it does
  // NOT: the close button occupies y 12–56 of the same box at the same inline
  // edge, and a 44px control centred in 112px spans y 34–78. Measured on this
  // branch before the fix, at BOTH 375 and 1440, the close button and the
  // `end` chevron overlapped by 22px — the MEH-2038 collision class, in a fork
  // MEH-2038 never saw. Anchoring to the band's bottom puts the control at
  // y 66–110, clear of the close button by 10px, and the counter is centred on
  // the cross axis so the three never contend for the same pixels.
  //
  // MEH-4467: with no photo in the whole list (`bare`) the band is one row, so
  // the arrows stand beside close and share instead, 4.25rem in from the edge.
  const chevronY = bare
    ? "top-3"
    : fullFrame ? "top-1/2 -translate-y-1/2" : "bottom-2";

  const dietKeys = productDietKeys(product);
  // MEH-1305 F, verbatim: a numeric price goes through the canonical
  // Any numeric price, also one written only in the sizes; ProductPrice draws it
  // with no forced direction, so ₪ sits where it does in every price (24/12,
  // PriceDirectionGuard.test.js). A free-text price_range is DATA (MEH-1140 —
  // never reformatted, except a bare number or range, MEH-3076 priceLabelText)
  // and renders in the natural direction.
  const numericPrice = hasNumericPrice(product);
  // MEH-2924: no price at all = a seasonal price, said in words — never «₪».
  const freeTextPrice = numericPrice
    ? null
    : priceLabelText(product.price_range) || t("product_price.varies");

  // The WhatsApp channel is the producer's phone, normalised exactly as every
  // other WA surface does it (lib/utils normalizePhone → getWhatsAppHref).
  // This href keeps the PRODUCT-name prefill — deliberately not
  // getPrimaryContactHref's generic business prefill (contact-method.js:46),
  // which knows nothing about which product is open.
  const digits = normalizePhone(producer?.phone);
  const waHref = digits
    ? getWhatsAppHref(
        digits,
        `${t("producer.detail.sections.products.sheet_wa_prefill", {
          name: product.name || "",
        })}\n\n${tChips("source_line")}`,
      )
    : null;

  // MEH-1916. The primary CTA is the producer's chosen channel; WhatsApp is the
  // fallback, not the default. Two separate misses used to collapse into the
  // same "no CTA" state:
  //   - a producer whose channel is website/phone/email got a WhatsApp button
  //     in spite of her choice;
  //   - a producer with no phone got a sheet with no action at all.
  const method = getPrimaryMethod(producer);
  const methodHref = method === "whatsapp" ? waHref : getPrimaryContactHref(producer);
  // The chosen channel's own field is empty (backend validation should prevent
  // this — defense in depth, same posture as contact-method.js:31-33). Rather
  // than end the sheet on a dead end, fall back to WhatsApp AS THE PRIMARY when
  // a phone exists. The secondary link is suppressed in that case: it would be
  // the identical href rendered twice.
  const waIsPrimary = Boolean(!methodHref && waHref) || method === "whatsapp";
  const primaryHref = methodHref || waHref;
  const primaryMethod = waIsPrimary ? "whatsapp" : method;
  const variant = getCtaVariant(primaryMethod, producer);
  const PrimaryIcon = variant.Icon;
  // MEH-1525, mirroring PrimaryContactButton.jsx:78-79 and
  // StickyContactBar.jsx:58-63: a business-website CTA carries referral UTM and
  // drops `noreferrer` (keeps `noopener`) so the owner's analytics can attribute
  // the visit. Website only — social / external_order hrefs and rel untouched.
  const isWebsite = primaryMethod === "website";
  const primaryFinalHref = isWebsite ? withReferralParams(primaryHref) : primaryHref;
  const opensAway = waIsPrimary || isPrimaryExternal(producer);
  // Quiet escape hatch: when the producer routes elsewhere but still has a
  // phone, WhatsApp stays reachable as a TEXT link — one loud CTA per sheet, so
  // the chosen channel is not visually contested (MEH-1901 layout invariant).
  const showSecondaryWa = !waIsPrimary && Boolean(waHref);

  // MEH-4692: a product she can order on the site is ordered, not asked about.
  // The sheet used to end on the contact button whatever the business offered,
  // so a plain product (no sizes, no add-ons) had no way into the cart from
  // here at all: ProductOrderBlock renders only for a product with a choice.
  // Now the footer leads with the SAME control the product row carries
  // (RowOrderControl — one rule for "how she acts on this product", so the
  // row and the sheet cannot disagree again), and the contact drops to the
  // quiet text link, as ContactCard and the sticky bar did in MEH-4001.
  // A product with a choice keeps its «הוספה» per size in the body; a product
  // the owner marked out keeps the wide «לעדכן אותי» in the body.
  // A shared `?product=` link opens the sheet as soon as the page hydrates,
  // before the order menu arrives. At a business that takes site orders the
  // footer then waits quietly (contact as the text link) instead of flashing
  // the loud contact button that «הוספה» replaces a moment later.
  // `menuPending` is the order cart's own "still reading the menu" flag
  // (use-order-cart.js `pending`): once the read ends with no menu (failed,
  // paused, nothing orderable) the loud contact button comes back.
  const canOrder = Boolean(order?.orderable && order.onChange);
  const orderHere = canOrder || menuPending;
  // Marked out by the owner: the body's wide «לעדכן אותי» stands in — unless
  // she already has it in the cart, when the stepper stays for «−», as on the row.
  const inCart = canOrder && pickedOf(order.picks ?? {}, String(order.orderable.id)) > 0;
  // MEH-4821: this sheet covers the page's order bar, so once the product is in
  // the cart the footer carries the bar's own button and contact circle. The
  // sheet stays open after «הוספה» on purpose: that is where she sets the
  // quantity, adds a second size, or the same dish with other add-ons
  // (DishChoiceBlock). The stepper does not move under a second tap: this row
  // takes the place of the contact link (both 48px), and with no link there
  // (no contact, or a WhatsApp question by the price) it goes above the
  // stepper, since the sheet grows upwards.
  const footerOrder =
    canOrder &&
    (order.orderable.in_stock || inCart) &&
    !addedInSheet(order.orderable);
  // In the cart the contact is a circle beside «להזמנה» (SheetOrderRow): not twice.
  const asksByPrice = Boolean(footerOrder && waIsPrimary && primaryHref);
  const rowAbove = !primaryHref || asksByPrice;
  const orderRow = inCart && order.onOpenOrder && (
    <SheetOrderRow
      order={order}
      producer={producer}
      footerOrder={footerOrder}
      above={rowAbove}
      href={primaryHref}
      method={primaryMethod}
      external={opensAway}
    />
  );

  // MEH-2045: the POSITIONS mirror themselves (logical start-/end-), the
  // GLYPHS do not — a caret is a picture, so it has to be chosen per direction
  // or `/en` gets two arrows pointing the wrong way.
  const PrevIcon = isRtl ? CaretRight : CaretLeft;
  const NextIcon = isRtl ? CaretLeft : CaretRight;

  const fireWaTracking = () => {
    pingWhatsAppBeacon(producer?.id);
    markWhatsAppClickedLocal(producer?.id);
  };

  return (
    <div
      className="fixed inset-0 z-product-sheet flex items-end justify-center bg-black/40 enter-scrim md:items-center"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      role="presentation"
      data-testid="product-sheet-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={product.name}
        data-testid="product-sheet"
        // Stable frame while paging: a sheet that pages has ONE height, its
        // 85vh cap, so a short description no longer shrinks it. The panel
        // sits on the bottom edge on a phone, so every height change used to
        // move its top, and the photo with it. A single product keeps the
        // content-sized sheet, and so does a list with no photo at all
        // (MEH-4467): there is no photo to move, and 85vh was mostly empty.
        className={`vv-pin enter-sheet md:enter-dialog relative flex w-full max-h-[85vh] flex-col rounded-t-2xl bg-surface shadow-xl md:max-w-md md:rounded-2xl ${
          // One height for the whole list, so the arrows stay where they are.
          canPage ? (listHasPhoto ? "h-[85vh]" : "h-[min(85vh,30rem)]") : ""
        }`}
      >
        <IconButton
          ref={closeRef}
          onClick={onClose}
          label={t("producer.detail.sections.products.sheet_close_aria")}
          data-testid="product-sheet-close"
          className={`absolute top-3 end-3 z-10 ${OVERLAY_CONTROL_CLS}`}
        >
          <span className={OVERLAY_ICON_FACE}><X size={OVERLAY_ICON_SIZE} aria-hidden="true" /></span>
        </IconButton>
        {/* MEH-4467: pull the handle down to close, as on the other phone
            sheets. It sits between the two corner buttons, over the photo. */}
        <div
          className="absolute top-0 inset-x-20 z-10 flex justify-center pt-2 pb-5 cursor-grab touch-none md:hidden"
          data-testid="product-sheet-handle"
          {...dragHandle}
          aria-hidden="true"
        >
          <div className="w-11 h-[5px] rounded-full bg-surface shadow-md" />
        </div>
        {/* MEH-3622: share THIS product — the page's own URL + `?product=<id>`,
            which the page already opens on arrival (PR #3972). Wolt and Etsy
            give every item its own link; a post about one cake should open
            the cake. Mirrors the close button: start corner, same inset.
            Hidden in the owner's preview (MEH-2916): there the page URL is the
            dashboard preview or a private draft link. The URL is built only
            when the button is clicked, never rendered, so SSR is not a concern. */}
        {!isPreview && (
          <div className="absolute top-3 start-3 z-10" data-testid="product-sheet-share">
            <ShareButton
              variant="overlay"
              subject="product"
              url={productShareUrl(product.id)}
              title={product.name}
            />
          </div>
        )}

        {/* Scroll body. The description is the reason this sheet exists, so it
            is the thing allowed to grow — the CTA lives in the footer below,
            outside the scroller, and stays reachable however long the text. */}
        <div
          ref={scrollRef}
          className="flex-1 overflow-y-auto"
          data-testid="product-sheet-scroll"
        >
          {/* A real photo earns the full square. The no-photo state does NOT:
              at 80px in the grid a typographic square reads as a thumbnail, but
              at sheet width it becomes a near-empty 375px block that pushes the
              description — the whole reason this sheet exists — and the price
              below the fold. Measured at 375 and 1440 before this fork existed
              (qa-artifacts/MEH-1901/*-noimage-before.png): the placeholder took
              ~60% of the panel. It collapses to a short band instead. */}
          <div
            className={`relative w-full overflow-hidden rounded-t-2xl ${
              bare ? "h-[4.25rem]" : `bg-background ${fullFrame ? "aspect-[4/3] max-h-[45svh]" : "h-28"}`
            }`}
            onTouchStart={canPage ? onTouchStart : undefined}
            onTouchEnd={canPage ? onTouchEnd : undefined}
            data-testid="product-sheet-media"
          >
            {hasPhoto ? (
              <>
              <Image
                src={img}
                alt={product.name}
                fill
                className="object-cover"
                sizes="(max-width: 768px) 100vw, 448px"
                onError={() => setFailedSrc(img)}
              />
              <Pressable
                ref={zoomRef}
                type="button"
                onClick={() => setZoom(true)}
                aria-label={t("producer.detail.sections.products.sheet_photo_enlarge")}
                aria-haspopup="dialog"
                data-testid="product-sheet-photo-enlarge"
                className="absolute inset-0 cursor-zoom-in focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
              />
              </>
            ) : bare ? null : (
              // MEH-1305 E: the same typographic no-photo cell the grid uses —
              // the product's initial in Frank Ruhl on a bg-primary/[0.06]
              // tint, NO leaf glyph and no package icon.
              <div
                className="flex h-full w-full items-center justify-center bg-primary/[0.06]"
                aria-label={t("producer.card.aria.image_missing", { name: product.name })}
                role="img"
              >
                <span
                  className="font-headline-md text-4xl text-primary/40"
                  aria-hidden="true"
                >
                  {product.name?.trim()?.[0] || "•"}
                </span>
              </div>
            )}

            {/* MEH-2045: prev/next + counter, overlaying the image box — so on
                a no-photo product they ride the short h-28 band the MEH-1901
                fork collapses to. That band is unchanged in height and a 44px
                control still fits inside it; the controls simply sit closer
                together there than on a full square.

                POSITIONING IS LOGICAL (start-/end-), NOT physical. start-2 is
                the visual RIGHT in RTL = "previous", end-2 the visual LEFT =
                "next" — the same construction Lightbox.jsx:209,218 uses and
                annotates. That is what rtl.md's "carousel prev/next arrows"
                exception licenses here: the arrows are directional and must not
                be flipped by a bidi sweep. It is NOT a licence to hardcode
                left-/right-, which would invert on the LTR /en locale
                (layout.js:201). Only the glyphs are chosen per direction. */}
            {canPage && (
              <>
                {canPrev && (
                  <Pressable
                    ref={prevRef}
                    type="button"
                    onClick={onPrev}
                    onFocus={() => {
                      pageFocus.current = "prev";
                    }}
                    aria-label={t("producer.detail.sections.products.sheet_prev_aria")}
                    data-testid="product-sheet-prev"
                    className={`absolute z-10 ${bare ? "start-[min(4.25rem,22vw)]" : "start-2"} ${chevronY} ${OVERLAY_CONTROL_CLS}`}
                  >
                    <span className={OVERLAY_ICON_FACE}><PrevIcon size={OVERLAY_ICON_SIZE} aria-hidden="true" /></span>
                  </Pressable>
                )}

                {canNext && (
                  <Pressable
                    ref={nextRef}
                    type="button"
                    onClick={onNext}
                    onFocus={() => {
                      pageFocus.current = "next";
                    }}
                    aria-label={t("producer.detail.sections.products.sheet_next_aria")}
                    data-testid="product-sheet-next"
                    className={`absolute z-10 ${bare ? "end-[min(4.25rem,22vw)]" : "end-2"} ${chevronY} ${OVERLAY_CONTROL_CLS}`}
                  >
                    <span className={OVERLAY_ICON_FACE}><NextIcon size={OVERLAY_ICON_SIZE} aria-hidden="true" /></span>
                  </Pressable>
                )}

                {/* Centred with inset-x-0 + mx-auto + w-fit rather than the
                    left-1/2/-translate-x-1/2 idiom: same result, no physical
                    class, so no rtl-ok exception is needed at all. */}
                <div
                  aria-live="polite"
                  aria-label={t("producer.detail.sections.products.sheet_counter_aria", {
                    current: index + 1,
                    total,
                  })}
                  data-testid="product-sheet-counter"
                  className={`absolute inset-x-0 ${bare ? "top-[1.4rem]" : "bottom-2"} z-10 mx-auto w-fit rounded-full bg-surface/90 px-2.5 py-1 text-xs font-medium tabular-nums text-text`}
                >
                  {/* MEH-1933: "2 / 5" is an EN run, a neutral run, an EN run.
                      Under UBA rule N1 the neutral " / " inherits the
                      paragraph's R direction and the whole fraction renders
                      reversed. dir="ltr" is the fix that actually holds —
                      Lightbox.jsx:236 carries the same pair. */}
                  <span dir="ltr">
                    {index + 1} / {total}
                  </span>
                </div>
              </>
            )}
          </div>

          {zoomed && createPortal(<Lightbox images={[product.image_url]} startIndex={0} onClose={() => setZoom(false)} />, document.body)}

          <div className="flex flex-col gap-3 p-4">
            <Heading level={2} size={3} lang={hebrewLang(product.name)}>
              {product.name}
            </Heading>
            <ProductWeekdaysLine product={product} className="-mt-2 text-sm text-fg-muted" />

            {/* Plain words with a dot between, no frame: nothing here is pressed. Per-PRODUCT flags, so no "100%" language and no
                whole-business claim — MEH-1508 owns the producer-level facility
                story, and .claude/rules/labels.md keeps the two scopes apart. */}
            {dietKeys.length > 0 && (
              <ul
                className="flex flex-wrap"
                data-testid="product-sheet-diet"
              >
                {dietKeys.map((key) => (
                  <li
                    key={key}
                    className="text-xs text-fg-muted before:content-['·'] before:mx-1.5 first:before:hidden"
                  >
                    {t(`producer.detail.sections.products.diet.${key}`)}
                  </li>
                ))}
              </ul>
            )}

            {/* PR #3974: a «ללא גלוטן» product made in a shared facility is
                exactly where a celiac buyer needs the facility sentence — on
                the product, not only up in the business header. Same string,
                same self-declaration styling (plain text, no icon). */}
            {product.is_gluten_free === true && producer?.gluten_free_facility === "shared" && (
              <p
                className="text-xs text-fg-muted leading-relaxed"
                data-testid="product-sheet-gluten-facility"
              >
                {t("producer.detail.header.gluten_facility.shared")}
              </p>
            )}

            {product.description && (
              <p
                className="whitespace-pre-line text-sm leading-relaxed text-text"
                data-testid="product-sheet-description"
                lang={hebrewLang(product.description)}
              >
                {product.description}
              </p>
            )}

            {/* MEH-3977: «מבית …» — a shop's product made by another
                business on the site links to that business (the API sends it
                only while that business is live). */}
            {product.source_producer?.slug && (
              <p className="text-sm text-fg-muted" data-testid="product-sheet-made-by">
                {t("producer.detail.sections.products.made_by")}{" "}
                <Link prefetch={false} href={producerPath(product.source_producer)}>{product.source_producer.name}</Link>
              </p>
            )}

            {/* MEH-4254: the package's own stamp, quoted — never «כשר». */}
            <ProductStampLine product={product} variant="sheet" />

            {/* MEH-2662 · MEH-3450: what the owner declared about the food. */}
            {/* key: a row opened on one product must not stay open on the next (paging keeps the sheet mounted). */}
            <ProductFacts key={product.id} product={product} />
            <AlcoholWarning products={[product]} />

            {numericPrice && (
              <p className="font-medium text-text" data-testid="product-sheet-price">
                <ProductPrice product={product} />
                <NameUnitPrice product={product} />
              </p>
            )}
            {freeTextPrice && (
              <p className="font-medium text-text" data-testid="product-sheet-price">
                {freeTextPrice}
              </p>
            )}
            <ProductOrderBlock
              product={product}
              orderable={order?.orderable ?? null}
              picks={order?.picks}
              onChange={order?.onChange}
            />
            {/* A question about the product, where its price is read and not
                under «הוספה» (Sapir 1/1/2027, MEH-4821). */}
            <AskAboutProduct show={asksByPrice && !orderRow} href={primaryFinalHref} method={primaryMethod} producerId={producer?.id} />
            {/* MEH-4000 follow-up (placement A): the wide «לעדכן אותי» for a
                product the owner marked out. */}
            {order?.orderable && !order.orderable.in_stock && !footerOrder && (
              <RestockControl
                producerId={producer?.id}
                productId={order.orderable.id}
                productName={product.name}
                wide
              />
            )}
          </div>
        </div>

        {/* No footer at all only when BOTH the chosen channel's field and the
            phone are missing — the one state with genuinely nothing to offer. */}
        {orderHere && (footerOrder || primaryHref || orderRow) && (
          <div className="border-t border-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            {rowAbove && orderRow}
            {footerOrder && (
              <div className="flex justify-center [&>button]:w-full" data-testid="product-sheet-order">
                <RowOrderControl
                  orderable={order.orderable}
                  picks={order.picks ?? {}}
                  onChange={order.onChange}
                  onChoose={() => {}}
                  producerId={producer?.id}
                  main
                />
              </div>
            )}
            {!rowAbove && orderRow}
            {primaryHref && !orderRow && !asksByPrice && (
              <ExternalLink
                href={primaryFinalHref}
                {...(opensAway
                  ? { target: "_blank", rel: isWebsite ? "noopener" : "noopener noreferrer" }
                  : {})}
                data-testid="product-sheet-contact-secondary"
                data-method={primaryMethod}
                onClick={() => trackPrimaryCtaClick(producer?.id, primaryMethod)}
                className={`${footerOrder ? "mt-3 " : ""}flex min-h-[48px] items-center justify-center gap-1.5 text-sm text-fg-muted text-link transition hover:text-text focus-visible:ring-2 focus-visible:ring-primary/40`}
              >
                {waIsPrimary && <WhatsappLogo size={16} weight="fill" aria-hidden="true" />}
                {waIsPrimary
                  ? t("producer.detail.sections.products.sheet_cta")
                  : getPrimaryContactLabel(producer, t)}
              </ExternalLink>
            )}
          </div>
        )}

        {!orderHere && primaryHref && (
          <div className="border-t border-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
            <ExternalLink
              href={primaryFinalHref}
              {...(opensAway
                ? {
                    target: "_blank",
                    rel: isWebsite ? "noopener" : "noopener noreferrer",
                  }
                : {})}
              // The WhatsApp testid is load-bearing outside this ticket's scope
              // (qa-meh1901-sheet.mjs:87 [deleted probe, docs/media-archive.md] queries it), so a WA
              // primary keeps it byte-for-byte; other channels get the neutral
              // id. `data-method` is the stable discriminator either way.
              data-testid={waIsPrimary ? "product-sheet-wa-cta" : "product-sheet-cta"}
              data-method={primaryMethod}
              // MEH-1426 → MEH-2999: same handler as ContactCard and the
              // sticky bar — any primary channel is recorded + unlocks reviews.
              // MEH-2999: a non-WhatsApp primary is recorded too (any channel
              // opens the server's review gate, MEH-2204).
              onClick={() => trackPrimaryCtaClick(producer?.id, primaryMethod)}
              className={`${variant.className} w-full text-center`}
            >
              <PrimaryIcon size={20} weight="fill" aria-hidden="true" />
              {waIsPrimary
                ? t("producer.detail.sections.products.sheet_cta")
                : getPrimaryContactLabel(producer, t)}
            </ExternalLink>

            {showSecondaryWa && (
              <ExternalLink
                href={waHref}
                newTab
                data-testid="product-sheet-wa-secondary"
                onClick={fireWaTracking}
                className="mt-3 flex min-h-touch items-center justify-center gap-1.5 text-sm text-fg-muted text-link transition hover:text-text focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <WhatsappLogo size={16} weight="fill" aria-hidden="true" />
                {t("producer.detail.sections.products.sheet_secondary_wa")}
              </ExternalLink>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
