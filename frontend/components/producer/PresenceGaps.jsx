// @ts-check
"use client";

/**
 * Module:   PresenceGaps
 * Purpose:  On the dashboard home of a live business: what the presence check
 *           done on this device (/join/check) found missing and a tool here
 *           fills — site orders, her own questions and answers, the Google profile, reviews. Each row opens
 *           the tool; «להסתיר את הרשימה» removes the list from this device.
 * Does NOT: list products, hours or photos: the setup checklist asks for those
 *           and marks them itself (ProfileCompletenessCard.jsx). Nor what the
 *           page already answers by being here (a website, AI, mentions).
 *           Sends nothing to the server.
 * Related:  lib/presence-saved.js · lib/presence-check.js · docs/features/presence-check.md.
 * History:  MEH-4407 (Sapir 23/12: the check and the dashboard are connected).
 *
 * States: no check on this device, all done, a business not live yet
 * or an organizer (nothing is drawn) · 1 / up to 4 rows · hidden (one line
 * says so, and nothing after a reload, until the next check).
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import Pressable from "@/components/ui/Pressable";
import RowList from "@/components/ui/RowList";
import { forgetGaps, useSavedGaps } from "@/lib/presence-saved";

/** Enough reviews on the page for the row to leave. */
const REVIEWS_ENOUGH = 3;

/** @type {{ key: string, from: string[], href: string, done: (p: any) => boolean }[]} */
const ROWS = [
  { key: "orders", from: ["ordering"], href: "/producer/dashboard/orders", done: (p) => Boolean(p.takes_site_orders) },
  { key: "faq", from: ["faq"], href: "/producer/dashboard/edit#faq", done: (p) => (p.faqs ?? []).length > 0 },
  { key: "google", from: ["maps", "details"], href: "/producer/dashboard/google-profile", done: (p) => Boolean(p.google_place_id) },
  { key: "reviews", from: ["reviews"], href: "/producer/dashboard/reviews", done: (p) => (p.reviews_count ?? 0) >= REVIEWS_ENOUGH },
];

/**
 * @param {{ producer: any, ordersOn?: boolean }} props `ordersOn`: ordering
 *   exists on this server (GET /producers/me/order-settings answered).
 */
export default function PresenceGaps({ producer, ordersOn = false }) {
  const t = useTranslations("dashboard.producer.presence_gaps");
  const gaps = useSavedGaps();
  const [hidden, setHidden] = useState(false);
  const hiddenNote = useRef(/** @type {HTMLParagraphElement | null} */ (null));
  // The button that had focus is gone with the list: the line that replaces it takes it.
  useEffect(() => {
    if (hidden) hiddenNote.current?.focus();
  }, [hidden]);
  // An organizer's page has no orders, reviews or Google details of its own.
  if (producer?.status !== "approved" || producer.kind === "organizer") return null;
  if (hidden) {
    return <p ref={hiddenNote} tabIndex={-1} role="status" className="mb-8 text-sm text-fg-muted focus:outline-none">{t("hidden")}</p>;
  }
  const rows = ROWS.filter((r) => r.from.some((id) => gaps.includes(id)) && !r.done(producer) && (r.key !== "orders" || ordersOn));
  if (rows.length === 0) return null;

  return (
    <section
      className="bg-background border border-border rounded-lg p-6 mb-8"
      aria-labelledby="presence-gaps-heading"
      data-testid="presence-gaps"
    >
      <Heading level={2} size={4} id="presence-gaps-heading">{t("heading")}</Heading>
      <RowList className="mt-3">
        {rows.map((r) => (
          <li key={r.key}>
            <Link
              href={r.href}
              className="flex min-h-touch items-center gap-2 py-2 text-sm font-medium text-primary focus-ring rounded"
              data-testid={`presence-gaps-${r.key}`}
            >
              {t(`rows.${r.key}`)}
              <CaretLeft size={14} aria-hidden="true" className="ms-auto shrink-0 ltr:rotate-180" />
            </Link>
          </li>
        ))}
      </RowList>
      <Pressable
        onClick={() => {
          forgetGaps();
          setHidden(true);
        }}
        className="mt-2 min-h-touch text-sm text-fg-muted underline underline-offset-2 focus-ring rounded"
        data-testid="presence-gaps-hide"
      >
        {t("hide")}
      </Pressable>
    </section>
  );
}
