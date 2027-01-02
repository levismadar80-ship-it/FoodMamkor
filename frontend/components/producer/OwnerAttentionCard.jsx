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
 *           MEH-3180 (the billing notice, while it runs); MEH-4467 (rows
 *           where the page contradicts itself, with «אין כאן טעות» under the ⋮,
 *           and a kashrut certificate about to end); MEH-4823 (products
 *           with no photo, last row, hidden and returning like allergens);
 *           MEH-4467 (a sale with no seller number yet); MEH-4821 (three
 *           rows, then «הצגת עוד»).
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import DismissHintMenu from "@/components/DismissHintMenu";
import DismissHintNotice from "@/components/DismissHintNotice";
import InlineMessage from "@/components/ui/InlineMessage";
import { surfaceLook } from "@/components/ui/surface-look";
import Heading from "@/components/ui/Heading";
import ShowMore from "@/components/ui/ShowMore";
import useDismissedHints from "@/hooks/useDismissedHints";
import { formatDate } from "@/lib/format-date";
import { addDays } from "@/lib/order-date";
import { formatPrice } from "@/lib/utils";

// Sapir 01/01/2027: three rows, the rest behind «הצגת עוד»; the order of
// attentionRows keeps what waits for an answer in the three.
const ROWS_SHOWN = 3;
const LIST_ID = "owner-attention-list";
const ALLERGENS_HINT = "attention:allergens:";
const PHOTOS_HINT = "attention:photos:";
// Rows hidden with the count they had; each comes back when the count grows.
const COUNTED_HINTS = [ALLERGENS_HINT, PHOTOS_HINT];
// backend/app/services/page_contradictions.py: one key per kind and values,
// so «אין כאן טעות» holds until the words or the numbers change.
const CHECK_HINT = "attention:check:";
/**
 * The owner's own words, quoted. A starting price saved as «90» gets its
 * currency sign, and a sign stays on the line of its number (no-break space).
 * @param {string} quote
 */
const quoted = (quote) =>
  /^\d[\d.,]*$/.test(quote) ? formatPrice(quote.replaceAll(",", "")) : quote.replaceAll(/ (?=\p{Sc})/gu, "\u00A0");
/** The field that fixes each kind of contradiction. @type {Record<string, string>} */
const CHECK_HREF = {
  price: "/producer/dashboard/edit#pricing",
  delivery_on: "/producer/dashboard/edit#delivery",
  delivery_off: "/producer/dashboard/edit#delivery",
  pickup: "/producer/dashboard/edit#locations",
};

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

/**
 * MEH-4467: the hidden counted rows whose count went down since, with the
 * count to keep now (0 = forget the hide). Without it a row hidden at 3 stayed
 * hidden after all three were fixed and a new one was added, against its own
 * words («היא תחזור אם יתווספו»).
 * @param {string[]} hints @param {any} attention
 * @returns {{ key: string, dismissed: boolean }[]}
 */
function staleHides(hints, attention) {
  const counts = { [ALLERGENS_HINT]: attention?.products_no_allergens, [PHOTOS_HINT]: attention?.products_no_photo };
  return hints.flatMap((hint) => {
    const prefix = COUNTED_HINTS.find((p) => hint.startsWith(p));
    const now = prefix ? counts[prefix] : null;
    // A count the server could not read (-1, or missing) lowers nothing.
    if (!prefix || !Number.isInteger(now) || now < 0 || now >= Number(hint.slice(prefix.length))) return [];
    return [now === 0 ? { key: hint, dismissed: false } : { key: `${prefix}${now}`, dismissed: true }];
  });
}

/** The line after a hide. @param {string} key */
function hiddenText(key) {
  if (key.startsWith(ALLERGENS_HINT)) return "allergens_hidden";
  if (key.startsWith(PHOTOS_HINT)) return "photos_hidden";
  return key.startsWith(CHECK_HINT) ? "check_hidden" : "menu_hidden";
}

/**
 * MEH-4467: the page says two things that do not fit, at most one row of a
 * kind. A kind this screen does not know (a newer backend) shows nothing.
 * @param {any} attention @param {string} locale
 */
function pageCheckRows(attention, locale) {
  const checks = Array.isArray(attention.page_checks) ? attention.page_checks : [];
  /** @type {AttentionRowData[]} */
  const rows = checks.filter((/** @type {any} */ c) => CHECK_HREF[c.kind]).map((/** @type {any} */ c) => ({
    key: `check-${c.kind}`,
    text: [`check_${c.kind}`, { quote: quoted(c.quote), product: c.product ?? "", price: c.price == null ? "" : formatPrice(c.price) }],
    cta: "check_cta",
    href: CHECK_HREF[c.kind],
    hideKey: c.key,
    hideLabel: "check_ok",
  }));
  if (attention.kashrut_ends_on) {
    rows.push({
      key: "kashrut",
      text: ["kashrut", { date: formatDate(attention.kashrut_ends_on, locale) }],
      cta: "kashrut_cta",
      href: "/producer/dashboard/edit#kashrut",
    });
  }
  return rows;
}

const SIGNUP_HREF = {
  event: "/producer/dashboard/events",
  experience: "/producer/dashboard/experiences",
};

/**
 * `hideKey`: only on a suggestion row (MEH-4467), the dismissed-hint key it is hidden under.
 * `hideLabel`: the ⋮ item's words when «לא רלוונטי» is not the reason.
 * @typedef {{ key: string, text: [string, Record<string, any>], cta: string, href: string, hideKey?: string, hideLabel?: string }} AttentionRowData
 */

/**
 * MEH-3180: the written notice runs. It has a last day, so it comes before the
 * rows that can wait; it stays after an approval, which can still change. Once
 * the day passed with none, paid orders are stopped until there is one.
 * @param {any} notice @param {string} locale
 * @returns {{ key: string, text: [string, Record<string, any>], cta: string, href: string }[]}
 */
function billingRows(notice, locale) {
  const row = { key: "billing", href: "/producer/dashboard/billing" };
  if (notice?.stopped) return [{ ...row, text: ["billing_stopped", {}], cta: "billing_cta" }];
  if (!notice?.choose_until) return [];
  const dates = {
    until: formatDate(notice.choose_until, locale),
    start: formatDate(addDays(notice.choose_until, 1), locale),
  };
  return [{ ...row, text: [notice.waiting ? "billing" : "billing_info", dates], cta: notice.waiting ? "billing_cta" : "group_buys_cta" }];
}

/**
 * The rows to show, in a fixed order: orders waiting (MEH-3316), live rescue bags (MEH-3767), a billing notice under way (MEH-3180), reviews, the item with the most new
 * sign-ups, funded group buys, what the page contradicts and a kashrut certificate about to end (MEH-4467),
 * no products yet (MEH-3430), products with no allergens
 * marked (MEH-3445), products with no photo (MEH-4823). «menu» needs 0 products; «allergens», «photos» and a price check need some.
 * @param {any} attention
 * @param {{ isOrganizer?: boolean, hasWorkshops?: boolean, locale?: string }} [who]
 * @returns {AttentionRowData[]}
 */
function attentionRows(attention, { isOrganizer = false, hasWorkshops = false, locale = "he" } = {}) {
  if (!attention) return [];
  /** @type {AttentionRowData[]} */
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
  rows.push(...billingRows(attention.billing_notice, locale));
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
  // MEH-4467: something is on sale and the buyer cannot see the number the law
  // asks for. The field is in the order settings, also with ordering off.
  if (attention.seller_number_missing) {
    rows.push({ key: "seller_number", text: ["seller_number", {}], cta: "photos_cta", href: "/producer/dashboard/orders#order-settings" });
  }
  rows.push(...pageCheckRows(attention, locale));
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
 * One row: what waits, the link to the tool, and on a suggestion row the ⋮.
 * `slot`: some row in the list has a ⋮, so a row without one keeps its
 * 44px empty and every link stays in one column.
 * @param {{ row: AttentionRowData, onHide: (key: string) => void, slot: boolean }} props
 */
function AttentionRow({ row, onHide, slot }) {
  const tA = useTranslations("dashboard.producer.attention");
  const text = tA(row.text[0], row.text[1]);
  return (
    <li data-testid={`owner-attention-${row.key}`} className="flex flex-wrap items-center gap-x-3 py-2">
      <span className="flex-1 min-w-24 text-sm text-text">{text}</span>
      <Link
        href={row.href}
        className="min-h-touch inline-flex items-center text-sm text-primary font-medium text-link shrink-0"
      >
        {tA(row.cta)}
      </Link>
      {row.hideKey ? (
        <DismissHintMenu item={text} onDismiss={() => onHide(/** @type {string} */ (row.hideKey))} testId={`attention-hide-${row.key}`} label={row.hideLabel && tA(row.hideLabel)} />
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
  const tList = useTranslations("group_buys.delivery");
  const locale = useLocale();
  const [all, setAll] = useState(false);
  const dh = useDismissedHints(producer);
  const { hints, sync } = dh;
  // Once per visit, from the counts the page loaded with.
  useEffect(() => {
    for (const change of staleHides(hints, attention)) sync(change.key, change.dismissed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a hide made on this screen already holds today's count
  }, [attention]);
  const rows = attentionRows(attention, { isOrganizer, hasWorkshops, locale }).filter((row) => !isHidden(dh.hints, row.hideKey));
  const shown = all ? rows : rows.slice(0, ROWS_SHOWN);
  const justHid = dh.lastHidden?.startsWith("attention:") ? dh.lastHidden : null;
  // The «ביטול» line keeps the card up even when the hide took its last row.
  if (rows.length === 0 && !justHid) return null;
  return (
    <section
      data-testid="owner-attention"
      aria-labelledby="owner-attention-heading"
      className={`${surfaceLook("white", "card", "strong")} px-4 pt-4 pb-2 mb-6`}
    >
      <Heading level={2} size={4} id="owner-attention-heading" className="mb-2">
        {t("title")}
      </Heading>
      {rows.length > 0 && (
        <ul id={LIST_ID} className="divide-y divide-border">
          {shown.map((row) => (
            <AttentionRow key={row.key} row={row} onHide={dh.hide} slot={shown.some((other) => other.hideKey)} />
          ))}
        </ul>
      )}
      {rows.length > ROWS_SHOWN && (
        <div className="flex justify-center border-t border-border">
          <ShowMore
            size="inline"
            expanded={all}
            aria-controls={LIST_ID}
            label={all ? tList("show_less") : t("show_more", { count: rows.length - ROWS_SHOWN })}
            onClick={() => setAll((now) => !now)}
            data-testid="owner-attention-more"
          />
        </div>
      )}
      {justHid && (
        <DismissHintNotice
          text={t(hiddenText(justHid))}
          onUndo={dh.undo}
          testId="attention-hidden"
        />
      )}
      {dh.failed && <InlineMessage data-testid="attention-hide-error">{tSave("save_error_fallback")}</InlineMessage>}
    </section>
  );
}
