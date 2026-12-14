"use client";

import { MapPin } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

/** Switch the current discovery results to their map view. */
export default function DiscoveryMapLink({ href, label, shortLabel, testId }) {
  const intent = useIntentPrefetch();
  return (
    <Link href={href} prefetch={false} {...intent(href)} data-testid={testId} aria-label={shortLabel ? label : undefined}
      className="flex min-h-11 shrink-0 items-center rounded-full text-primary focus-ring">
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-primary">
        <MapPin size={16} aria-hidden="true" />
        {shortLabel ? (
          <><span className="md:hidden">{shortLabel}</span><span className="hidden md:inline">{label}</span></>
        ) : label}
      </span>
    </Link>
  );
}
