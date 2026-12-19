// @ts-check
"use client";

import HistoryBackLink from "@/components/HistoryBackLink";

/**
 * Module:   Breadcrumb
 * Purpose:  The «→ חזרה» row at the top of an item or listing page. No trail
 *           is drawn, on any width.
 * Does NOT: draw «בית › … › page». Sapir 13/12 (staging review, decision
 *           «להוריד מכל הדפים»): the trail on desktop repeated the header, the
 *           nav and the h1. Search engines still read the path from the
 *           BreadcrumbList JSON-LD (lib/seo.js), which is unchanged; `items`
 *           is kept so each page still says where it sits, in one place.
 * Related:  components/HistoryBackLink.jsx (shown only when a page of the site
 *           is behind this one).
 * History:  MEH-2989 / MEH-3019 (phone: back instead of the trail); 11/12 the
 *           phone rule moved here; 13/12 the trail is gone on desktop too.
 *
 * A page that renders its own back control (the business page, event /
 * experience / group-buy pages) passes `phoneBack={false}`, so there is never
 * two; such a page gets nothing from here.
 *
 * @param {{ items?: { href?: string, label: string }[], className?: string, phoneBack?: boolean }} props
 */
export default function Breadcrumb({ className = "", phoneBack = true }) {
  if (!phoneBack) return null;
  // The page's own spacing (className) wins over the default gap.
  return <HistoryBackLink className={className || "mb-2"} />;
}
