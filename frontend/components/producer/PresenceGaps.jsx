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
 * States: no check on this device, all done, or a business not live yet
 * (nothing is drawn) · 1 / up to 4 rows · hidden (gone until the next check).
 */

import { useTranslations } from "next-intl";
import { CaretLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import Pressable from "@/components/ui/Pressable";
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

/** @param {{ producer: any }} props */
export default function PresenceGaps({ producer }) {
  const t = useTranslations("dashboard.producer.presence_gaps");
  const gaps = useSavedGaps();
  if (producer?.status !== "approved") return null;
  const rows = ROWS.filter((r) => r.from.some((id) => gaps.includes(id)) && !r.done(producer));
  if (rows.length === 0) return null;

  return (
    <section
      className="bg-background border border-border rounded-lg p-6 mb-8"
      aria-labelledby="presence-gaps-heading"
      data-testid="presence-gaps"
    >
      <Heading level={2} size={4} id="presence-gaps-heading">{t("heading")}</Heading>
      <ul className="mt-3 divide-y divide-border">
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
      </ul>
      <Pressable
        onClick={forgetGaps}
        className="mt-2 min-h-touch text-sm text-fg-muted underline underline-offset-2 focus-ring rounded"
        data-testid="presence-gaps-hide"
      >
        {t("hide")}
      </Pressable>
    </section>
  );
}
