// @ts-check
"use client";

/**
 * Module:   AlertReachLine
 * Purpose:  MEH-4281 — one line in the add-product form saying who hears about
 *           a new product: the customers who asked for updates from this
 *           business. Owners did not know a new product sends a message.
 * Touches:  GET /producers/me/alert-reach (the same people fire_alerts sends to).
 * Does NOT: send anything, or count delivery-area / event alerts.
 * Related:  components/ProductsSection.jsx (the only mount point);
 *           backend/app/routers/alerts.py alert_reach.
 * History:  MEH-4281 (creation).
 */

import { useTranslations } from "next-intl";
import { Bell } from "@phosphor-icons/react";
import { useUserApi } from "@/lib/use-api";
import { useOptionalAuth } from "@/lib/auth-context";
import { AlertReachSchema } from "@/lib/api-responses";

/**
 * Outside an AuthProvider (unit tests that mount ProductsSection bare) the
 * line is left out rather than throwing from useAuth inside useUserApi.
 */
export default function AlertReachLine() {
  return useOptionalAuth() ? <ReachLine /> : null;
}

/** 0 → how it works; 1 / many → the count. Loading or a bad answer → nothing. */
function ReachLine() {
  const t = useTranslations("settings.products.alert_reach");
  const { data } = useUserApi("/producers/me/alert-reach");
  const parsed = data === undefined ? null : AlertReachSchema.safeParse(data); // rule 19
  if (!parsed?.success) return null;
  const count = parsed.data.new_product;
  return (
    <p className="flex items-start gap-2 text-sm text-fg-muted" data-testid="alert-reach-line">
      <Bell size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{count > 0 ? t("some", { count }) : t("none")}</span>
    </p>
  );
}
