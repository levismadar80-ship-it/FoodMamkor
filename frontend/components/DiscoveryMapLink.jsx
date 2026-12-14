"use client";

import { MapPin, MapTrifold, Rows } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

/** Switch the current discovery results to their map view. */
export default function DiscoveryMapLink({ href, label, view = "map", testId, variant = "default" }) {
  const t = useTranslations();
  const subtle = variant === "subtle";
  const Icon = view === "list" ? Rows : subtle ? MapTrifold : MapPin;
  const visibleLabel = t(view === "list" ? "map.applied.list_view" : "nav.map");
  const intent = useIntentPrefetch();
  return (
    <Link href={href} prefetch={false} {...intent(href)} data-testid={testId} aria-label={label ?? visibleLabel}
      className="flex min-h-11 shrink-0 items-center rounded-full text-primary focus-ring">
      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-sm font-semibold ${subtle
        ? "bg-primary/10 hover:bg-primary/15"
        : "border border-border bg-surface hover:border-primary"}`}>
        <Icon size={16} aria-hidden="true" />
        {visibleLabel}
      </span>
    </Link>
  );
}
