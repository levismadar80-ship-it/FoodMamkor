// @ts-check
"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import {
  CaretUp,
  Clock,
  DotsThree,
  Phone,
  UsersThree,
} from "@phosphor-icons/react";

import PrimaryContactButton, { waGreeting } from "@/components/PrimaryContactButton";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import FactLine from "@/components/ui/FactLine";
import Pressable from "@/components/ui/Pressable";
import { ContactCircle, scrollToProducts, takesSiteOrdersFirst } from "@/components/public/OrderBar"; // MEH-4001
import { CHANNEL_ICONS } from "@/lib/channel-icons";
import { contactHref, duplicatesPrimary, getPrimaryMethod } from "@/lib/contact-method";
import { instagramHandle } from "@/lib/social-links";
import { withReferralParams } from "@/lib/utils";
import { whatsappUpdatesHref } from "@/components/WhatsAppUpdatesPill";
import { trackContactClick, trackPrimaryCtaClick } from "@/lib/contact-tracking";
import { showToast } from "@/lib/toast";
import { usePreviewMode } from "@/lib/preview-mode"; // MEH-2916

// MEH-1221: silent-mailto fallback window. mailto: fails silently on desktops
// with no mail handler (no error, no navigation). The email circle is a bare
// mailto and shows no address (MEH-2775: only the SOLE-channel row shows it),
// so a customer on such a desktop has NO email path at all. We race this
// timer against window "blur" / visibilitychange (either fires when a handler
// grabs focus); timer wins → no handler → copy the address + toast so she can paste it.
// REUSES: frontend/app/[locale]/share/ShareClient.jsx:104-143 (MEH-1220/1223)
// — same detection mechanics + MEH-1223 real-success flag (a double failure
// shows the failure toast, never a false "copied").
const MAIL_FALLBACK_MS = 1200;
import { copyText } from "@/lib/clipboard";
import ExternalLink from "@/components/ui/ExternalLink";

function armMailtoFallback(email, t) {
  if (!email) return;
  let timer;
  const removeListeners = () => {
    window.removeEventListener("blur", onHandlerOpened);
    document.removeEventListener("visibilitychange", onVisibility);
  };
  const onHandlerOpened = () => {
    clearTimeout(timer);
    removeListeners();
  };
  const onVisibility = () => {
    if (document.hidden) onHandlerOpened();
  };
  window.addEventListener("blur", onHandlerOpened);
  document.addEventListener("visibilitychange", onVisibility);
  timer = setTimeout(async () => {
    removeListeners();
    const copied = await copyText(email);
    showToast.error(
      copied
        ? t("producer.detail.contact_card.email_fallback_toast")
        : t("producer.detail.contact_card.email_copy_failed_toast"),
    );
  }, MAIL_FALLBACK_MS);
}

/**
 * Module:   ContactCard
 * Purpose:  The single editorial contact card for the producer detail
 *           page — exactly one primary CTA, ready-made question links, and
 *           a quiet secondary-channel icon row. Rendered twice by
 *           ProducerDetail: once inline on mobile/tablet (the
 *           IntersectionObserver target for the sticky bar) and once as
 *           the desktop sticky sidebar.
 * Touches:  contact-tracking (WhatsApp beacon + per-channel click ping).
 * Does NOT: own the sticky-bar visibility (StickyContactBar + useStickyBar),
 *           the order-status line, or follow/save/share — status + quiet
 *           actions moved to ProducerHeader (MEH-1334: one status home,
 *           one home per action).
 * Related:  StickyContactBar.jsx.
 * History:  MEH-1146 chunk A (creation — action-hierarchy rebuild,
 *           consolidates the old ContactSidebar + ActionRow CTAs);
 *           MEH-1334 chunk 1 (status line + follow/share row removed);
 *           MEH-1551 (degenerate states — sole channel renders a labeled row,
 *           phone reveal swaps in place instead of appending a sibling);
 *           MEH-1583 (reveal adopts the geometry of the element it replaces —
 *           one row anatomy across every cell of the count x state matrix);
 *           MEH-2626 (whatsapp_group circle → tracked «עדכונים» bell);
 *           MEH-3459 (also the organizer page's contact card). MEH-3460 moved
 *           the ready-made questions out of this card into the business page's
 *           own «שאלות נפוצות» section, so the organizer page shows none.
 *           MEH-4001: a business that takes site orders leads with «להזמנה»,
 *           the contact as a circle beside it.
 */

// Secondary contact channels rendered as the quiet icon row. Each entry's
// href comes from the one table in lib/contact-method.js (contactHref,
// MEH-2991) — the organizer page reads the same table. The channel equal to the primary
// method is filtered out so it never duplicates the big CTA.
//
// MEH-2775: `display` is what the SOLE-channel info row shows instead of the
// channel's name — the value people recognise (the number, @handle, domain,
// address), the way Google Maps / Yelp list contact details on desktop. A
// channel without one (facebook / order form / updates: their value is a long
// URL that says nothing) keeps its `single.*` label.
const CHANNELS = [
  // MEH-4147 (Sapir 02/12): the business's own WhatsApp chat (wa.me from its
  // phone). Before this, WhatsApp lived ONLY in the big button, so moving the
  // button to the website / phone / email made WhatsApp vanish from the page
  // (מגבנא). It is a row channel like any other: dropped by the primary-method
  // filter below when WhatsApp IS the button, so it never doubles it
  // (MEH-1466 / MEH-1049). Same greeting as the button (waGreeting).
  {
    key: "whatsapp",
    Icon: CHANNEL_ICONS.whatsapp,
    href: (p, t) => contactHref("whatsapp", p, t ? waGreeting(t, p) : ""),
    display: (p) => p.phone?.trim() || null,
  },
  {
    key: "phone",
    Icon: CHANNEL_ICONS.phone,
    href: (p) => contactHref("phone", p),
    display: (p) => p.phone?.trim() || null,
  },
  {
    key: "instagram",
    Icon: CHANNEL_ICONS.instagram,
    href: (p) => contactHref("instagram", p),
    display: (p) => {
      const handle = instagramHandle(p.instagram);
      // A legacy row stored as a full URL is not a handle — keep the label
      // rather than print "@https://…" (social-links.js: URL rows out of scope).
      return handle && !/[/:]/.test(handle) ? `@${handle}` : null;
    },
  },
  // MEH-1525: the business-website tile carries referral UTM (rel drops
  // noreferrer at the render site below). Social / order tiles are untouched.
  {
    key: "website",
    Icon: CHANNEL_ICONS.website,
    href: (p) => withReferralParams(contactHref("website", p)),
    display: (p) => websiteHost(p.website),
  },
  {
    key: "email",
    Icon: CHANNEL_ICONS.email,
    href: (p) => contactHref("email", p),
    display: (p) => p.contact_email?.trim() || null,
  },
  { key: "facebook", Icon: CHANNEL_ICONS.facebook, href: (p) => contactHref("facebook", p) },
  // MEH-4564: a short app link (vm.tiktok.com/…) holds no name to show.
  {
    key: "tiktok",
    Icon: CHANNEL_ICONS.tiktok,
    href: (p) => contactHref("tiktok", p),
    display: (p) => p.tiktok?.match(/tiktok\.com\/(@[\w.]+)/)?.[1] || null,
  },
  { key: "external_order", Icon: CHANNEL_ICONS.external_order, href: (p) => contactHref("external_order", p) },
  // MEH-4564: the table-booking link.
  { key: "reservation", Icon: CHANNEL_ICONS.reservation, href: (p) => contactHref("reservation", p) },
  // MEH-2626: the business's own WhatsApp link (group or channel).
  // MEH-3585: no longer a «עדכונים» bell — the page's one bell is Mehamakor's
  // own updates toggle (ProducerUpdatesButton, MEH-2526), and two bells with
  // one name read as the same button twice (Sapir 21/11). The circle is named
  // for what it opens, the way Google Business Profile / Facebook list a
  // business's own channels: «ערוץ וואטסאפ» or «קבוצת וואטסאפ», each with its
  // own icon. Still not the WhatsApp logo, so it never reads as a second
  // «שליחת הודעה» (MEH-1466 / MEH-1049). A tap stays a contact click
  // (method "whatsapp_group", reviews gate).
  {
    key: "whatsapp_group",
    Icon: CHANNEL_ICONS.whatsapp_group,
    iconFor: (p) => (isWhatsappGroupChat(p) ? UsersThree : CHANNEL_ICONS.whatsapp_group),
    labelKey: (p) => (isWhatsappGroupChat(p) ? "whatsapp_group_chat" : "whatsapp_channel"),
    href: whatsappUpdatesHref,
  },
];

/** MEH-3585: a chat.whatsapp.com invite is a group; anything else (whatsapp.com/channel/…) a channel. */
function isWhatsappGroupChat(p) {
  return /(^|\/\/)chat\.whatsapp\.com\//i.test(whatsappUpdatesHref(p) || "");
}

/** MEH-2775: "https://www.x.co.il/shop/" → "x.co.il" — the host people know. */
function websiteHost(raw) {
  const v = (raw || "").trim();
  if (!v) return null;
  const host = v.replace(/^[a-z]+:\/\//i, "").replace(/^www\./i, "").split(/[/?#]/)[0];
  return host || null;
}

// MEH-1551: the circle and the single-channel row are two renderings of the
// same link, so the target/rel policy lives in one place. Output for the
// circle is unchanged — phone stays a bare tel:, website keeps noopener only
// (MEH-1525 referral), everything else noopener noreferrer.
const linkAttrs = (key) =>
  key === "phone"
    ? {}
    : { target: "_blank", rel: key === "website" ? "noopener" : "noopener noreferrer" };

// MEH-1583: the ONE row anatomy. Both full-width affordances — the labeled
// sole-channel row and the revealed number row — spread this constant, which
// is what makes "(1 x closed)" and "(1 x open)" provably the same box (zero
// layout jump on reveal). MEH-1551 fixed the reveal's POSITION but left it
// wearing pill anatomy (inline-flex + rounded-full + no w-full), so a card
// could show two geometric languages at once. Only the trailing state classes
// (hover/text colour) differ per affordance.
// MEH-2775: the box is gone. A bordered full-width row sitting right under the
// bordered «שאלה אחרת?» pill read as one more question (Sapir 06/11). The row
// is now a plain info line — icon + value — under the same hairline the
// circle grid already has, so a sole channel reads as a contact DETAIL.
// One row of the four-column grid. More channels than this → three + «עוד».
const CHANNEL_ROW_MAX = 4;

const ROW_ANATOMY = "flex w-full min-w-0 items-center gap-2 min-h-touch text-sm rounded-md";

/** MEH-2775: a value in Latin script runs LTR so "@handle" keeps its "@" first. */
const isLatinValue = (v) => /[a-z0-9]/i.test(v) && !/[\u0590-\u05FF]/.test(v);

// Up to this many channels stand as bare circles beside the clock line; from
// the next one they need their names under them (MEH-2592 C).
const BARE_CIRCLES_MAX = 2;

// Icons people know without a name. In the business card a row of only these
// drops the names, so the products come up on a phone's first screen (Sapir
// 28/12); any other channel, and the open «עוד», brings the names back.
const KNOWN_ICONS = new Set(["whatsapp", "phone", "instagram", "website", "email", "facebook", "tiktok"]);

const CHANNEL_LINK = "group flex min-w-0 flex-col items-center gap-1.5 text-center text-xs max-[359px]:text-2xs leading-tight text-text rounded-lg [overflow-wrap:anywhere] focus-visible:ring-2 focus-visible:ring-primary";
// Under «להזמנה» (from md) one or two channels look like the icon row of three.
const NO_RING_FROM_MD = "md:border-transparent md:bg-transparent md:hover:bg-green-50";
const channelIconBox = (plain) =>
  `flex aspect-square w-11 max-w-full items-center justify-center rounded-full transition group-hover:bg-green-50 group-hover:text-primary ${plain ? "text-action-primary" : "bg-background text-primary-dark"}`;

/** How the row lays out: one labelled line, icons alone, or icons with names. */
function channelRowClass(single, plain, inCard) {
  if (single) return `flex flex-col gap-1 ${inCard ? "-mb-2" : "mt-4"}`;
  if (plain) return "flex flex-wrap justify-center gap-x-6 -mb-2";
  // Four tracks at normal size, but reflow when the 2.75rem circles no longer
  // fit at enlarged text (MEH-4300).
  return "grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(22%,2.75rem)),1fr))] gap-x-1 gap-y-3 mt-5 [overflow-wrap:anywhere]";
}

/**
 * Every channel of the business that has a link, its main one first when
 * `withPrimary` (it then has no button of its own beside them).
 */
function channelsOf(producer, t, withPrimary) {
  const primaryMethod = getPrimaryMethod(producer);
  const others = CHANNELS.filter(
    (c) => c.key !== primaryMethod && !duplicatesPrimary(c.key, producer) && c.href(producer, t),
  );
  const primary = withPrimary && CHANNELS.find((c) => c.key === primaryMethod && c.href(producer, t));
  return primary ? [primary, ...others] : others;
}

/** What the row shows, and what waits behind «עוד». */
const splitChannels = (channels, canExpand) =>
  canExpand ? [channels.slice(0, CHANNEL_ROW_MAX - 1), channels.slice(CHANNEL_ROW_MAX - 1)] : [channels, []];

/** A desktop has no dialer: a tap shows the number. Read at click time, not while rendering. */
const tapShowsNumber = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;

/** Something to show under the name: a clock line, a channel or a number. */
const hasContact = (producer, t, next) =>
  Boolean(next?.text || producer.secondary_phone?.trim() || channelsOf(producer, t, true).length > 0);

/**
 * «איסוף מחר, מ-08:00». On a phone it stands with the channels (ContactLead),
 * from md under the facts (ProducerDetail). Holds its height while the
 * menu is on its way.
 * @param {{ next: { pending: boolean, text: string | null } | null, className?: string, [key: string]: any }} props
 */
export function HandoverLine({ next, className = "", ...rest }) {
  if (!next?.pending && !next?.text) return null;
  return (
    <FactLine icon={next.text ? Clock : undefined} className={`text-sm text-muted min-h-[1lh] ${className}`} {...rest}>
      {next.text}
    </FactLine>
  );
}

/** «להזמנה», to the products. @param {{ className: string }} props */
function SiteOrderButton({ className }) {
  const t = useTranslations();
  return (
    <Button
      variant="primary"
      size="lg"
      className={className}
      onClick={scrollToProducts}
      data-testid="site-order-cta"
      data-inline-cta=""
    >
      {t("producer.detail.order_cart.cta")}
    </Button>
  );
}

/**
 * What the contact opens with: the clock line and the bare circles (a phone,
 * site orders), «להזמנה» with the contact beside it (the organizer page), or
 * the one contact button.
 */
function ContactLead({ producer, listPrimary, next, children }) {
  if (listPrimary) {
    return (
      <>
        {/* From md only: on a phone «להזמנה» is the floating pill (Sapir 28/12). */}
        <div className="hidden md:block">
          <SiteOrderButton className="w-full mb-2.5" />
        </div>
        {/* At enlarged text, the clock gets a readable row before the circles
            rather than shrinking to a few letters per line (spec 94). */}
        <div className="flex flex-wrap items-center gap-2 empty:hidden" data-testid="next-handover-row">
          <HandoverLine next={next} className="min-w-[min(10rem,100%)] flex-1 md:hidden" data-testid="next-handover" />
          {children}
        </div>
      </>
    );
  }
  if (!takesSiteOrdersFirst(producer)) return <PrimaryContactButton producer={producer} askHandover />;
  return (
    <div className="flex flex-wrap items-center gap-3 mb-2.5" data-testid="site-order-row">
      <ContactCircle producer={producer} testId="site-order-contact" />
      <SiteOrderButton className="flex-1 min-w-[min(10rem,100%)]" />
    </div>
  );
}

/**
 * `inCard`: inside the business card with the name (ProducerDetail, 27/12).
 * It draws no box of its own. For a business that
 * takes site orders it holds the clock line and every channel, the main one
 * included: «להזמנה» is then the floating pill, on screen from the start.
 * @param {{ producer: any, isVacation?: boolean, inCard?: boolean, next?: { pending: boolean, text: string | null } | null }} props
 */
export default function ContactCard({ producer, isVacation, inCard = false, next = null }) {
  const t = useTranslations();
  if (!inCard) {
    return (
      <Card padding="xl" className="[container-type:inline-size]" data-testid="contact-card">
        <ContactBody producer={producer} isVacation={isVacation} />
      </Card>
    );
  }
  const listPrimary = takesSiteOrdersFirst(producer);
  const empty = !hasContact(producer, t, next);
  // Nothing to show: no gap under the name. From md «להזמנה» is always here.
  if (empty && !listPrimary) return null;
  return (
    <div className={`${empty ? "hidden md:block" : ""} ${listPrimary ? "mt-1.5" : "mt-4"} md:mt-0`} data-testid="contact-card">
      <ContactBody producer={producer} isVacation={isVacation} inCard listPrimary={listPrimary} next={next} />
    </div>
  );
}

/** @param {{ producer: any, isVacation?: boolean, inCard?: boolean, listPrimary?: boolean, next?: { pending: boolean, text: string | null } | null }} props */
function ContactBody({ producer, isVacation, inCard = false, listPrimary = false, next = null }) {
  const t = useTranslations();
  const primaryMethod = getPrimaryMethod(producer);

  // MEH-1334 chunk 2: desktop phone tap reveals the number inline instead of
  // dialing (there's no dialer on desktop) — mobile keeps the tel: dial. The
  // device is read at click time via matchMedia so no unreliable UA sniff /
  // render-time guess is needed.
  const [phoneRevealed, setPhoneRevealed] = useState(false);

  // whatsapp primary has no matching row icon (its CTA is phone-derived), so
  // the phone tel: icon — a distinct "call" action — is intentionally kept.
  // MEH-4147: nor a circle that opens the same site as the button (website ↔
  // an order form on that website) — «אתר» showed twice on ארץ גשור.
  const available = channelsOf(producer, t, listPrimary);
  const bareCircles = listPrimary && available.length <= BARE_CIRCLES_MAX;

  // MEH-1583: once the number is on screen the phone LEAVES the channel map
  // entirely and the number takes its own full-width row as the last child of
  // the same container. Previously the phone entry stayed in the map and the
  // pill rendered in its slot, so a revealed card mixed a wide pill with 44px
  // circles on one line (Sapir 26/07, phone + instagram).
  const revealed = phoneRevealed && Boolean(producer.phone);
  const channels = revealed ? available.filter((c) => c.key !== "phone") : available;

  // MEH-1551: exactly one surviving channel used to render a lone unlabeled
  // 44px circle floating on its own — a degenerate state MEH-1334's icon-row
  // design never specified (it assumed a row of 3-6). One channel = one quiet
  // labeled row instead.
  // MEH-1583: computed AFTER the reveal filter on purpose — revealing the
  // phone on a 2-channel card leaves one survivor, and leaving THAT as a bare
  // circle would re-create the very orphan MEH-1551 closed.
  const single = !listPrimary && channels.length === 1;

  // Design pass 09/12 (Sapir chose it): eight circles in two rows read as a
  // generic icon grid. Past one full row, the card shows the first three
  // (CHANNELS order: WhatsApp, call, Instagram…) and a fourth «עוד» circle
  // that opens the rest in place. Up to four channels: all shown, no «עוד».
  const [showAllChannels, setShowAllChannels] = useState(false);
  const canExpand = available.length > CHANNEL_ROW_MAX;
  const extraChannelsId = useId();
  const [firstChannels, extraChannels] = splitChannels(channels, canExpand);

  // `|| revealed` is defensive only: since MEH-2775 a SOLE phone never reveals
  // (its number is already on the row), so a reveal always leaves ≥1 survivor.
  const rowChannels = bareCircles ? [] : firstChannels;
  const showChannelRow = rowChannels.length > 0 || revealed;
  const plain = inCard && !single && !showAllChannels && rowChannels.every((c) => KNOWN_ICONS.has(c.key));

  // Shared by both affordances (circle + single row) so the tracking and the
  // desktop phone-reveal behave identically whichever one is rendered.
  // MEH-2916: in the owner's preview every contact channel stays VISIBLE —
  // she is looking at how her page reads — but none of them acts. No href, so
  // no WhatsApp app switch and no dialler; out of the tab order; announced as
  // disabled. Sapir's ruling, 11/11.
  const isPreview = usePreviewMode();
  // `href` is written on each <a> (not spread) so the anchor stays a real,
  // keyboard-operable link to the linter as well as to the browser.
  const linkHref = (value) => (isPreview ? undefined : value);
  const previewInert = isPreview ? { role: "link", "aria-disabled": /** @type {const} */ ("true"), tabIndex: -1 } : {};

  const onChannelClick = (e, { key }) => {
    if (isPreview) {
      e.preventDefault(); // MEH-2916
      return;
    }
    // MEH-1334: on desktop a phone tap reveals the number inline (no dialer)
    // — swallow the tel: navigation and show the pill.
    // MEH-2775: a SOLE phone already shows its number, so there is nothing to
    // reveal — the tap stays a plain tel: link (desktop softphone can act).
    if (key === "phone" && !single && tapShowsNumber()) {
      e.preventDefault();
      setPhoneRevealed(true);
    }
    // MEH-2626: every channel is tracked now — the `track: false` opt-out
    // existed only for the old untracked whatsapp_group circle.
    // Fires exactly once per click (fallback must not double-track).
    // MEH-4147: the WhatsApp circle goes where the WhatsApp button goes — its
    // own beacon (contact-click 422s "whatsapp"); trackPrimaryCtaClick routes it.
    if (key === "whatsapp") trackPrimaryCtaClick(producer.id, key);
    else trackContactClick(producer.id, key);
    // MEH-1221: email-only silent-mailto fallback.
    if (key === "email") {
      armMailtoFallback(producer.contact_email?.trim(), t);
    }
  };

  // The look of ContactCircle, for the channel that stands beside it.
  const renderBareCircle = (channel) => {
    const Icon = channel.iconFor?.(producer) ?? channel.Icon;
    return (
      <ExternalLink
        key={channel.key}
        href={linkHref(channel.href(producer, t))}
        {...previewInert}
        {...linkAttrs(channel.key)}
        data-testid={`contact-channel-${channel.key}`}
        aria-label={t(`producer.detail.contact_card.aria.${channel.labelKey?.(producer) ?? channel.key}`)}
        onClick={(e) => onChannelClick(e, channel)}
        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-action-primary bg-surface-card text-action-primary focus-ring ${NO_RING_FROM_MD}`}
      >
        <Icon size={20} aria-hidden="true" />
      </ExternalLink>
    );
  };

  // MEH-1649: data-testid="contact-card" is a stable locator for the card
  // boundary. The QA harness asserts the closed-window note is a DOM
  // DESCENDANT of this container, not merely "not floating" — a note flung
  // anywhere else would satisfy the negative check alone (MEH-1592). Class
  // selectors are brittle; docs/E2E-LOCATORS.md mandates data-testid.
  const renderChannel = (channel) => {
    const { key, href } = channel;
    // MEH-3585: a channel may name and draw itself from its value.
    const Icon = channel.iconFor?.(producer) ?? channel.Icon;
    const labelKey = channel.labelKey?.(producer) ?? key;

    // MEH-1551: sole channel → a labeled quiet row (the visible label
    // IS the accessible name here, so no aria-label overriding it).
    // MEH-2775: the label is the channel's VALUE when it has one.
    if (single) {
      const value = channel.display?.(producer);
      return (
        <ExternalLink
          key={key}
          href={linkHref(href(producer, t))}
          {...previewInert}
          {...linkAttrs(key)}
          data-testid="contact-single-row"
          // MEH-2775: a bare value ("0501234567") says nothing to a
          // screen reader — prefix the channel's existing aria name.
          // The visible value stays inside the name (WCAG 2.5.3).
          aria-label={
            value
              ? `${t(`producer.detail.contact_card.aria.${labelKey}`)} ${value}`
              : undefined
          }
          onClick={(e) => onChannelClick(e, channel)}
          className={`${ROW_ANATOMY} text-primary-dark hover:text-primary hover:underline underline-offset-2 transition focus-visible:ring-2 focus-visible:ring-primary`}
        >
          <Icon size={18} className="shrink-0" aria-hidden="true" />
          {value ? (
            <span
              dir={isLatinValue(value) ? "ltr" : undefined}
              // full value on hover when a long email/domain truncates
              title={value}
              className={`truncate${key === "phone" ? " numeric" : ""}`}
            >
              {value}
            </span>
          ) : (
            t(`producer.detail.contact_card.single.${labelKey}`)
          )}
        </ExternalLink>
      );
    }

    return (
      <ExternalLink
        key={key}
        href={linkHref(href(producer, t))}
        {...previewInert}
        {...linkAttrs(key)}
        // MEH-1583: stable locator for the VRT reveal shot — the
        // circle's only other handle is its Hebrew aria-label, and
        // E2E must not key on copy (docs/E2E-LOCATORS.md).
        data-testid={`contact-channel-${key}`}
        // Same string as the visible name (WCAG 2.5.3 holds); kept so
        // the accessible name is the name alone, not "name + icon".
        aria-label={t(`producer.detail.contact_card.aria.${labelKey}`)}
        title={plain ? t(`producer.detail.contact_card.aria.${labelKey}`) : undefined}
        onClick={(e) => onChannelClick(e, channel)}
        className={CHANNEL_LINK}
      >
        <span className={channelIconBox(plain)}>
          <Icon size={plain ? 20 : 18} aria-hidden="true" />
        </span>
        {!plain && t(`producer.detail.contact_card.aria.${labelKey}`)}
      </ExternalLink>
    );
  };

  // MEH-4467: a business with a return date that takes site orders works, so it must not look dead.
  return (
      <div className={isVacation && !(takesSiteOrdersFirst(producer) && producer.vacation_until) ? "opacity-50 pointer-events-auto" : ""}>
        {/* MEH-1334: the "פתוח להזמנות" status line moved to the header meta
            line (3 states, one status home per page — revision-2 #2). */}

        {/* The one primary CTA — color/label driven by primary_contact_method
            (WhatsApp green only on WhatsApp). */}
        {/* MEH-2999: the button records its own click (any channel). */}
        {/* MEH-4001 (Sapir 29/11): a business that takes orders on the site
            leads with «להזמנה» (scrolls to «מוצרים»); its contact button
            becomes the round icon beside it, as on the order bar. */}
        <ContactLead producer={producer} listPrimary={listPrimary} next={next}>
          {bareCircles && available.length > 0 && (
            // Beside the clock the main channel closes the row, at the thumb.
            <span className="ms-auto flex max-w-full shrink-0 flex-wrap gap-2 md:mx-auto md:gap-6 md:-mb-2">
              {channels.filter((c) => c.key !== primaryMethod).map(renderBareCircle)}
              <ContactCircle producer={producer} testId="site-order-contact" className={NO_RING_FROM_MD} />
            </span>
          )}
        </ContactLead>

        {/* MEH-1652: the closed-window context line that used to sit here is
            GONE, not reworded. It said the message "תמתין לבית העסק" — a claim
            about what the business would do, which BRAND.md §7 forbids and
            ADR-031 explains we can never observe (the CTA is a `wa.me` deep
            link; the message never touches our servers). MEH-1546 → MEH-1600 →
            MEH-1649 each rewrote this one line and each stayed untrue, because
            the problem was never the wording. §7's answer for "nothing honest
            to say" is silence, so the button now stands on its own. The order
            window itself is still said — as a SCHEDULE, in
            OrderWindowScheduleBlock (MEH-1875), and as a status in
            ProducerHeader. Do NOT re-add a note here without a claim the site
            can actually verify. */}

        {/* MEH-3460 (Sapir 20/11): «שאלות נפוצות» left this card for its own
            section under «משלוחים» (ProducerSections). The card keeps one job:
            the button and the channel icons. */}

        {/* Secondary channels — MEH-2592 C: a four-column grid of 44px cream
            circles, each with its name under it (the existing aria strings,
            now visible), like the action row on a Google Maps place card.
            Seven bare circles in two rows gave no hint which was which. */}
        {showChannelRow && (
          <div
            // MEH-3460 (Sapir 20/11, option ב): no hairline. With the questions
            // gone from the card, the button and the channels read as one unit.
            className={channelRowClass(single, plain, inCard)}
            // MEH-3191: no list roles — a listitem role on an <a> replaces the
            // link role (axe aria-allowed-role), so a screen reader lost "link".
          >
            {rowChannels.map(renderChannel)}
            {canExpand && (
              <Pressable
                type="button"
                onClick={() => setShowAllChannels((open) => !open)}
                aria-expanded={showAllChannels}
                aria-controls={extraChannelsId}
                aria-label={t(showAllChannels ? "producer.detail.contact_card.less_aria" : "producer.detail.contact_card.more_aria")}
                data-testid="contact-channels-more"
                className={CHANNEL_LINK}
              >
                <span className={channelIconBox(plain)}>
                  {/* Dots alone say nothing (Sapir 28/12): among bare icons the word stands instead. */}
                  {plain && <span className="text-sm font-medium">{t("producer.detail.contact_card.more")}</span>}
                  {!plain && (showAllChannels ? <CaretUp size={18} aria-hidden="true" /> : <DotsThree size={18} weight="bold" aria-hidden="true" />)}
                </span>
                {!plain && t(showAllChannels ? "producer.detail.contact_card.less" : "producer.detail.contact_card.more")}
              </Pressable>
            )}
            {canExpand && (
              <div id={extraChannelsId} data-testid="contact-channels-extra" className={showAllChannels ? "contents" : "hidden"}>
                {showAllChannels && extraChannels.map(renderChannel)}
              </div>
            )}

            {/* MEH-1583: the revealed number is the LAST child of the same
                container and wears ROW_ANATOMY, so it reads as one more row
                rather than a pill wedged between circles. The full grid span puts
                it on its own line under any
                surviving circles. dir="ltr" + .numeric sit on the NUMBER SPAN
                only — on the row they would flip the icon to the visual end in
                RTL; on the span they just stop the digits reordering. Still a
                tel: link so a desktop softphone / click-to-call can act on it. */}
            {revealed && (
              <ExternalLink
                href={linkHref(contactHref("phone", producer))}
                {...previewInert}
                data-testid="revealed-phone"
                className={`${ROW_ANATOMY} ${single ? "" : "col-span-full"} text-primary-dark focus-visible:ring-2 focus-visible:ring-primary`}
              >
                <Phone size={18} className="shrink-0" aria-hidden="true" />
                <span dir="ltr" className="numeric min-w-0 [overflow-wrap:anywhere]">
                  {producer.phone.trim()}
                </span>
              </ExternalLink>
            )}
          </div>
        )}

        {/* MEH-3339: the optional second number — one quiet text line, never a
            button. Call / WhatsApp / the sticky bar stay on producer.phone. A
            number without a label reads «טלפון נוסף». dir="ltr" sits on the
            digits only, so the label keeps its RTL place. */}
        {producer.secondary_phone?.trim() && (
          <p className="mt-3 text-sm text-fg-muted" data-testid="secondary-phone-line">
            {producer.secondary_phone_label?.trim() || t("producer.detail.contact_card.secondary_phone_default_label")}:{" "}
            <ExternalLink
              // One owner of tel: hrefs (ContactChannelsOneOwner guard) — fed
              // the second number, so no CTA ever reads it.
              href={contactHref("phone", { phone: producer.secondary_phone })}
              dir="ltr"
              className="tap-area numeric text-primary-dark underline focus-visible:ring-2 focus-visible:ring-primary rounded"
            >
              {producer.secondary_phone.trim()}
            </ExternalLink>
          </p>
        )}

        {/* MEH-1334: follow + share are not here — one home per action. Since
            28/12/2026 that home is the photo (ImageGallery). */}

        {/* MEH-1460: the "טעות בפרטים?" correction link moved OUT of the
            contact card to the page-end meta block (ProducerSections.jsx,
            below ReportButton) — the conversion card no longer mixes a
            site-directed action with the business-directed CTA. */}
      </div>
  );
}
