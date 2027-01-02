// @ts-check
"use client";

/**
 * Module:   AlertReachLine
 * Purpose:  MEH-4281 — one line in the add-product form saying who hears about
 *           a new product: the customers who asked for updates from this
 *           business. Owners did not know a new product sends a message.
 *           MEH-4467: the same line above «פרסום העדכון», for an update.
 * Touches:  GET /producers/me/alert-reach (the same people fire_alerts sends to).
 * Does NOT: send anything, or count delivery-area / event alerts.
 * Related:  components/ProductsSection.jsx (kind "product");
 *           app/[locale]/producer/dashboard/offer/PostsCard.jsx (kind "post");
 *           backend/app/routers/alerts.py alert_reach.
 * History:  MEH-4281 (creation); MEH-4467 (kind "post", 30/12/2026).
 */

import { useLocale, useTranslations } from "next-intl";
import { Bell } from "@phosphor-icons/react";
import { useUserApi } from "@/lib/use-api";
import { useOptionalAuth } from "@/lib/auth-context";
import { AlertReachSchema } from "@/lib/api-responses";
import { formatEventDate } from "@/lib/format-date";
import { parseNaiveUtc } from "@/lib/dates";
import { israelHhmm } from "@/lib/product-weekdays";
import { uiNames } from "@/components/ui/UiNames";

/**
 * Outside an AuthProvider (unit tests that mount ProductsSection bare) the
 * line is left out rather than throwing from useAuth inside useUserApi.
 * @param {{ kind?: "product" | "post" }} props
 */
export default function AlertReachLine({ kind = "product" }) {
  return useOptionalAuth() ? <ReachLine kind={kind} /> : null;
}

/**
 * Who a new update reaches: nobody signed up · all heard from the business
 * lately · some of them · all of them.
 * @param {(key: string, values?: Record<string, number>) => string} t
 * @param {{ new_post: number, new_post_now: number, new_post_waiting?: boolean }} reach
 */
function postLine(t, { new_post: total, new_post_now: now, new_post_waiting: waiting }) {
  if (total === 0) return t("none");
  if (now === 0) return t(waiting ? "waiting" : "all_capped");
  return now < total ? t("part", { now, total }) : t("all", { count: total });
}

/**
 * MEH-4467: when an alert held for the morning goes out, as the words of
 * producer.posts.alert_at: «ההתראה תישלח ביום ראשון ב-08:00.»
 * @param {string} iso @param {string} locale
 */
export function alertAtWords(iso, locale) {
  const at = parseNaiveUtc(iso);
  return {
    day: formatEventDate(at, locale, { weekday: "long" }),
    time: israelHhmm(at.toISOString()),
  };
}

/**
 * 0 → how it works; 1 / many → the count. Loading or a bad answer → nothing.
 * @param {{ kind: "product" | "post" }} props
 */
function ReachLine({ kind }) {
  const t = useTranslations("settings.products.alert_reach");
  const tPost = useTranslations("producer.posts.reach");
  const tPosts = useTranslations("producer.posts");
  const locale = useLocale();
  const { data } = useUserApi("/producers/me/alert-reach");
  const parsed = data === undefined ? null : AlertReachSchema.safeParse(data); // rule 19
  if (!parsed?.success) return null;
  const count = parsed.data.new_product;
  const { new_post_now: hearNow, new_post_at: heldUntil } = parsed.data;
  const productLine = count > 0 ? t("some", { count }) : t("none");
  return (
    <p className="flex items-start gap-2 text-sm text-fg-muted" data-testid="alert-reach-line">
      <Bell size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        {uiNames(kind === "post" ? postLine(tPost, parsed.data) : productLine)}
        {kind === "post" && hearNow > 0 && heldUntil && (
          <span className="block mt-1" data-testid="alert-held-line">
            {tPost("rest")} {tPosts("alert_at", alertAtWords(heldUntil, locale))}
          </span>
        )}
      </span>
    </p>
  );
}
