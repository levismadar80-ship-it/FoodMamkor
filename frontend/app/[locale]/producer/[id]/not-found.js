// @ts-check
"use client";

import { useTranslations } from "next-intl";
import StatusPage from "@/components/StatusPage";

// MEH-2567: shared StatusPage layout (also swaps next/link, which dropped /en,
// for the locale-aware Link inside it). Copy unchanged.
export default function ProducerNotFound() {
  const t = useTranslations("errors.producer_not_found");
  const nav = useTranslations("errors.not_found");
  const tCommon = useTranslations("common");
  return (
    <StatusPage
      icon="seed"
      title={t("heading")}
      body={t("message")}
      primary={{ href: "/map", label: tCommon("discover_nearby") }}
      exit={{ href: "/", label: nav("home") }}
    />
  );
}
