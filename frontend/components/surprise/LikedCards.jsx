// @ts-check
"use client";

/**
 * Module:   LikedCards
 * Purpose:  The «אהבתי» list under the swipe: what this browser kept, each row
 *           opening its page, with a way to take it off, and one button that
 *           sends the list in WhatsApp (she picks there who gets it).
 * States:   0 = nothing at all (the deck above says what to do) · 1 · many.
 * Related:  lib/liked-cards.js, lib/liked-share-text.js.
 * History:  02/01/2027 (creation).
 */
import { useLocale, useTranslations } from "next-intl";
import { WhatsappLogo, X } from "@phosphor-icons/react";
import BusinessLink from "@/components/BusinessLink";
import Button from "@/components/ui/Button";
import DotFacts from "@/components/ui/DotFacts";
import IconButton from "@/components/ui/IconButton";
import ProductThumb from "@/components/ui/ProductThumb";
import SectionHeading from "@/components/ui/SectionHeading";
import { routing } from "@/i18n/routing";
import { trackEvent } from "@/lib/analytics";
import { likedShareText } from "@/lib/liked-share-text";
import { useCityLabel } from "@/lib/place-names-context";
import { getWhatsAppHref } from "@/lib/utils";

const THUMB_PX = 56;

/** @param {{ cards: import("@/lib/liked-cards").LikedCard[] }} props */
function SendList({ cards }) {
  const t = useTranslations("surprise.share");
  const tShare = useTranslations("share_page");
  const locale = useLocale();
  const send = () => {
    const base = `${window.location.origin}${locale === routing.defaultLocale ? "" : `/${locale}`}`;
    window.open(getWhatsAppHref("", likedShareText(cards, base, t)), "_blank", "noopener,noreferrer");
    trackEvent("surprise_shared", { cards: cards.length });
  };
  return (
    <Button variant="outlined" size="sm" className="mt-4" onClick={send} leadingIcon={<WhatsappLogo size={18} aria-hidden="true" />} data-testid="liked-send">
      {tShare("whatsapp")}
    </Button>
  );
}

/** @param {{ cards: import("@/lib/liked-cards").LikedCard[], onOpen: (type: string) => void, onRemove: (key: string) => void }} props */
export default function LikedCards({ cards, onOpen, onRemove }) {
  const t = useTranslations("surprise");
  const cityLabel = useCityLabel();
  if (cards.length === 0) return null;
  return (
    <section className="mx-auto mt-10 w-full max-w-sm" aria-labelledby="liked-cards-heading" data-testid="liked-cards">
      <SectionHeading id="liked-cards-heading" size="content">{t("deck.keep")}</SectionHeading>
      <p className="mt-1 text-sm text-fg-muted">{t("liked.kept_here")}</p>
      <ul className="mt-3 divide-y divide-border">
        {cards.map((card) => (
          <li key={card.key} className="flex items-center gap-2" data-testid="liked-card">
            <BusinessLink href={card.href} onClick={() => onOpen(card.type)} className="flex min-w-0 flex-1 items-center gap-3 rounded py-2.5 focus-ring">
              <ProductThumb src={card.image ?? undefined} name={card.title} px={THUMB_PX} className="h-14 w-14 rounded-lg" decorative />
              <span className="min-w-0">
                <span className="block text-base font-medium text-text line-clamp-2"><bdi>{card.title}</bdi></span>
                <DotFacts as="span" className="block text-sm text-fg-muted" facts={[card.who, cityLabel(card.city)].filter(Boolean)} />
              </span>
            </BusinessLink>
            <IconButton label={t("liked.remove", { title: card.title })} onClick={() => onRemove(card.key)} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-fg-muted hover:bg-background-alt focus-ring">
              <X size={16} aria-hidden="true" />
            </IconButton>
          </li>
        ))}
      </ul>
      <SendList cards={cards} />
    </section>
  );
}
