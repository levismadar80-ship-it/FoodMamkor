// @ts-check
"use client";

import { useTranslations } from "next-intl";
import StatusPage from "@/components/StatusPage";

// MEH-4783: a shared favourites link that was stopped, or never existed. The
// same words for both: the page cannot tell them apart, on purpose.
export default function SharedFavoritesNotFound() {
  const t = useTranslations("favorites");
  const tError = useTranslations("error.api");
  return (
    <StatusPage
      icon="seed"
      title={tError("favorites_share_not_found")}
      body={t("shared.gone_body")}
      primary={{ href: "/producers", label: t("empty_cta") }}
    />
  );
}
