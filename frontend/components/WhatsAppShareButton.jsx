// @ts-check
"use client";

import { useTranslations } from "next-intl";
import { ShareNetwork } from "@phosphor-icons/react";
import { getWhatsAppHref } from "@/lib/utils";
import { producerPath } from "@/lib/producer-path";
import ExternalLink from "@/components/ui/ExternalLink";

/**
 * WhatsApp share button for producer pages — the viral loop.
 * Opens wa.me with a pre-filled message that includes the producer name,
 * city, and a link back to the profile.
 */
export default function WhatsAppShareButton({ producer, url }) {
  const t = useTranslations("whatsapp.share_button");
  if (!producer) return null;

  const shareUrl =
    url ||
    (typeof window !== "undefined"
      ? `${window.location.origin}${producerPath(producer)}`
      : "");

  const text = t("default_message", { name: producer.name, url: shareUrl });

  const href = getWhatsAppHref("", text);

  return (
    <ExternalLink
      href={href}
      newTab
      className="flex items-center justify-center gap-2 px-4 py-2.5 min-h-touch rounded-md text-sm font-medium border border-border bg-surface text-text hover:bg-background transition"
      aria-label={t("share_aria")}
    >
      {/* MEH-1049 (MEH-1074 Task A): neutral ShareNetwork icon (was a green
          WhatsappLogo) so this share affordance no longer reads as a second
          WhatsApp contact path next to the primary contact CTA. */}
      <ShareNetwork size={18} aria-hidden="true" />
      {t("share_to_friend")}
    </ExternalLink>
  );
}
