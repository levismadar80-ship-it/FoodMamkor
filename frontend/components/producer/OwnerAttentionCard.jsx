// @ts-check
"use client";

/**
 * Module:   OwnerAttentionCard
 * Purpose:  «מה ממתין לטיפול» — the top of the dashboard home lists what is
 *           waiting for the owner right now, each row one tap from the tool
 *           that handles it (MEH-3108; Airbnb «Today», Shopify home tasks).
 * Touches:  nothing — renders `attention` from GET /producers/me/dashboard
 *           (backend/app/services/owner_attention.py).
 * Does NOT: fetch, or show an empty state — with nothing waiting the card is
 *           not rendered at all.
 * Related:  app/[locale]/producer/dashboard/page.js (mounts it under the
 *           greeting).
 * History:  MEH-3108 (creation); MEH-3316 (on-site orders waiting, first row);
 *           MEH-3430 (no products yet → upload a menu, last row; not for an
 *           organizer, who has no catalog); MEH-3445 (products with no
 *           allergens marked, after the menu row; not for an organizer);
 *           MEH-4467 (the menu and allergens rows carry the ⋮ «לא רלוונטי
 *           לעסק שלנו», saved with the other dismissed hints; orders,
 *           reviews and the rest are someone waiting and never hide);
 *           MEH-3180 (the billing notice, while it runs); MEH-4823 (products
 *           with no photo, last row, hidden and returning like allergens).
 */

import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import DismissHintMenu from "@/components/DismissHintMenu";
import DismissHintNotice from "@/components/DismissHintNotice";
import InlineMessage from "@/components/ui/InlineMessage";
import useDismissedHints from "@/hooks/useDismissedHints";
import { formatDate } from "@/lib/format-date";
import { addDays } from "@/lib/order-date";

const ALLERGENS_HINT = "attention:allergens:";
const PHOTOS_HINT = "attention:photos:";
// Rows hidden with the count they had; each comes back when the count grows.
const COUNTED_HINTS = [ALLERGENS_HINT, PHOTOS_HINT];

/**
 * MEH-4467: is a suggestion row hidden? The menu row by its key; the
 * allergens and photos rows while their count is no higher than when hidden.
 * @param {string[]} hints @param {string | undefined} key
 */
function isHidden(hints, key) {
  if (!key) return false;
  const prefix = COUNTED_HINTS.find((p) => key.startsWith(p));
  if (!prefix) return hints.includes(key);
  const now = Number(key.slice(prefix.length));
  return hints.some((hint) => hint.startsWith(prefix) && Number(hint.slice(prefix.length)) >= now);
}

const SIGNUP_HREF = {
  event: "/producer/dashboard/events",
  experience: "/producer/dashboard/experiences",
};

/**
 * The rows to show, in a fixed order: orders waiting (MEH-3316), live rescue bags (MEH-3767), a billing notice under way (MEH-3180), reviews, the item with the most new
 * sign-ups, funded group buys, no products yet (MEH-3430), products with no allergens
 * marked (MEH-3445), products with no photo (MEH-4823). At most 8: «menu» needs 0 products and «allergens» needs some.
 * @param {any} attention
 * @param {{ isOrganizer?: boolean, hasWorkshops?: boolean, locale?: string }} [who]
 * `hideKey`: only on a suggestion row (MEH-4467), the dismissed-hint key it is hidden under.
 * @returns {{ key: string, text: [string, Record<string, any>], cta: string, href: string, hideKey?: string }[]}
 */
function attentionRows(attention, { isOrganizer = false, hasWorkshops = false, locale = "he" } = {}) {
  if (!attention) return [];
  /** @type {{ key: string, text: [string, Record<string, any>], cta: string, href: string, hideKey?: string }[]} */
  const rows = [];
  // MEH-3316: orders waiting for an answer come first — they expire.
  const orders = Number(attention.pending_orders) || 0;
  if (orders > 0) {
    rows.push({ key: "orders", text: ["orders", { count: orders }], cta: "orders_cta", href: "/producer/dashboard/orders" });
  }
  // MEH-3767: rescue bags open today — the owner hands them over against a
  // code, so they come right after orders. Only a real count shows the row
  // (an old backend sends nothing).
  const bags = Number(attention.live_rescue_offers) || 0;
  if (bags > 0) {
    rows.push({ key: "rescue", text: ["rescue", { count: bags }], cta: "rescue_cta", href: "/producer/dashboard/rescue" });
  }
  // MEH-3180: the written notice runs. It has a last day, so it comes before
  // the rows that can wait; it stays after a choice, which can still change.
  const notice = attention.billing_notice;
  if (notice?.choose_until) {
    rows.push({
      key: "billing",
      text: [notice.waiting ? "billing" : "billing_info", {
        until: formatDate(notice.choose_until, locale),
        start: formatDate(addDays(notice.choose_until, 1), locale),
      }],
      cta: notice.waiting ? "billing_cta" : "group_buys_cta",
      href: "/producer/dashboard/billing",
    });
  }
  const reviews = Number(attention.unreplied_reviews) || 0;
  if (reviews > 0) {
    rows.push({ key: "reviews", text: ["reviews", { count: reviews }], cta: "reviews_cta", href: "/producer/dashboard/reviews" });
  }
  const top = Array.isArray(attention.new_signups) ? attention.new_signups[0] : null;
  if (top && top.count > 0 && SIGNUP_HREF[/** @type {"event"|"experience"} */ (top.kind)]) {
    rows.push({
      key: "signups",
      text: ["signups", { count: top.count, title: top.title }],
      cta: "signups_cta",
      href: SIGNUP_HREF[/** @type {"event"|"experience"} */ (top.kind)],
    });
  }
  const funded = Number(attention.funded_group_buys) || 0;
  if (funded > 0) {
    rows.push({ key: "group_buys", text: ["group_buys", { count: funded }], cta: "group_buys_cta", href: "/producer/dashboard/group-buys" });
  }
  // MEH-3430: exactly 0 — the backend sends -1 when the count failed, and an
  // old backend sends nothing; neither must tell her she has no products.
  // MEH-4467: a workshop is the offering (as in the checklist and the submit
  // gate, MEH-4423), so a host with workshops and no products is not nagged.
  if (!isOrganizer && !hasWorkshops && attention.products === 0) {
    rows.push({ key: "menu", text: ["menu", {}], cta: "menu_cta", href: "/producer/dashboard/edit#products", hideKey: "attention:menu" });
  }
  // MEH-3445: products whose sheet says «בית העסק לא ציין אלרגנים».
  const unmarked = Number(attention.products_no_allergens) || 0;
  if (!isOrganizer && unmarked > 0) {
    rows.push({
      key: "allergens",
      text: ["allergens", { count: unmarked }],
      cta: "allergens_cta",
      href: "/producer/dashboard/edit?group=products#products",
      hideKey: `${ALLERGENS_HINT}${unmarked}`,
    });
  }
  // MEH-4823: products the public sees with no photo (page_payoffs.py).
  const noPhoto = Number(attention.products_no_photo) || 0;
  if (!isOrganizer && noPhoto > 0) {
    rows.push({
      key: "photos",
      text: ["photos", { count: noPhoto }],
      cta: "photos_cta",
      href: "/producer/dashboard/edit?group=products#products",
      hideKey: `${PHOTOS_HINT}${noPhoto}`,
    });
  }
  return rows;
}

/**
 * Is anything waiting for this owner? The home puts the numbers first when
 * nothing is (page.js, MEH-4467). Reads the stored hides only, so hiding the
 * last row does not reorder the page under her hand.
 * @param {any} attention @param {any} producer
 * @param {Parameters<typeof attentionRows>[1]} who
 */
export function hasAttention(attention, producer, who) {
  const hints = Array.isArray(producer?.dismissed_hints) ? producer.dismissed_hints : [];
  return attentionRows(attention, who).some((row) => !isHidden(hints, row.hideKey));
}

/** The «הסתרנו» line for the row just hidden. @param {string} key */
function hiddenTextKey(key) {
  if (key.startsWith(ALLERGENS_HINT)) return "allergens_hidden";
  return key.startsWith(PHOTOS_HINT) ? "photos_hidden" : "menu_hidden";
}

/**
 * One row: what waits, the link to the tool, and on a suggestion row the ⋮.
 * `slot`: some row in the list has a ⋮, so a row without one keeps its
 * 44px empty and every link stays in one column.
 * @param {{ row: ReturnType<typeof attentionRows>[number], onHide: (key: string) => void, slot: boolean }} props
 */
function AttentionRow({ row, onHide, slot }) {
  const tA = useTranslations("dashboard.producer.attention");
  const text = tA(row.text[0], row.text[1]);
  return (
    <li data-testid={`owner-attention-${row.key}`} className="flex items-center gap-3 py-2">
      <span className="w-2 h-2 rounded-full bg-primary shrink-0" aria-hidden="true" />
      <span className="flex-1 min-w-0 text-sm text-text">{text}</span>
      <Link
        href={row.href}
        className="min-h-touch inline-flex items-center text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current shrink-0"
      >
        {tA(row.cta)}
      </Link>
      {row.hideKey ? (
        <DismissHintMenu item={text} onDismiss={() => onHide(/** @type {string} */ (row.hideKey))} testId={`attention-hide-${row.key}`} />
      ) : (
        slot && <span className="w-11 shrink-0" aria-hidden="true" />
      )}
    </li>
  );
}

/**
 * `producer`: /producers/me, for the hints she already hid (MEH-4467).
 * @param {{ attention: any, producer?: any, isOrganizer?: boolean, hasWorkshops?: boolean }} props
 */
export default function OwnerAttentionCard({ attention, producer = null, isOrganizer = false, hasWorkshops = false }) {
  const t = useTranslations("dashboard.producer.attention");
  const tSave = useTranslations("settings.profile");
  const locale = useLocale();
  const dh = useDismissedHints(producer);
  const rows = attentionRows(attention, { isOrganizer, hasWorkshops, locale }).filter((row) => !isHidden(dh.hints, row.hideKey));
  const justHid = dh.lastHidden?.startsWith("attention:") ? dh.lastHidden : null;
  // The «ביטול» line keeps the card up even when the hide took its last row.
  if (rows.length === 0 && !justHid) return null;
  return (
    <section
      data-testid="owner-attention"
      aria-labelledby="owner-attention-heading"
      className="bg-surface border border-primary rounded-lg px-4 pt-4 pb-2 mb-6"
    >
      <h2 id="owner-attention-heading" className="font-semibold text-text mb-2">
        {t("title")}
      </h2>
      {rows.length > 0 && (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <AttentionRow key={row.key} row={row} onHide={dh.hide} slot={rows.some((other) => other.hideKey)} />
          ))}
        </ul>
      )}
      {justHid && (
        <DismissHintNotice
          text={t(hiddenTextKey(justHid))}
          onUndo={dh.undo}
          testId="attention-hidden"
        />
      )}
      {dh.failed && <InlineMessage data-testid="attention-hide-error">{tSave("save_error_fallback")}</InlineMessage>}
    </section>
  );
}
