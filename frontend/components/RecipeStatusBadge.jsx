// @ts-check
"use client";

/**
 * RecipeStatusBadge — MEH-590 chunk 3/4 of the producer-recipes epic.
 *
 * Renders the moderation state of a producer recipe as a small pill.
 * Four states mirror the DB CHECK constraint declared in MEH-588
 * migration f4c8a91e2b07: pending / approved / rejected / needs_revision.
 *
 * The look is ui/StatePill; this file maps the status to a tone and a label.
 */

import { useTranslations } from "next-intl";
import StatePill from "@/components/ui/StatePill";

const STATUS_TONE = {
  pending: "warning",
  approved: "success",
  rejected: "error",
  needs_revision: "warning",
};

/** @param {{ status: string, live?: boolean }} props  live: false while the business itself is not on the site */
export default function RecipeStatusBadge({ status, live = true }) {
  const t = useTranslations("recipes.status");
  const tone = STATUS_TONE[status];
  return <StatePill tone={tone}>{tone ? t(status === "approved" && !live ? "approved_not_live" : status) : status || "—"}</StatePill>;
}
