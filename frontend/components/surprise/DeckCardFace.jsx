// @ts-check
"use client";

/**
 * Module:   DeckCardFace
 * Purpose:  What one card of «הפתיעו אותי» shows, the same for every kind:
 *           photo, name, price, business and town, one line that depends on the
 *           kind (when, until when), and the way to where it is bought.
 * Does NOT: move (components/ui/SwipeDeck.jsx) or say anything the business did
 *           not declare. «טבעוני» and «צמחוני» are the product's own marks;
 *           kashrut, gluten and lactose stay off: each needs the sentence that
 *           stands beside it on the business page.
 * Related:  lib/surprise-deck.js (the shape), lib/use-offer-words.jsx.
 * History:  02/01/2027 (creation).
 */
import { useTranslations } from "next-intl";
import BusinessLink from "@/components/BusinessLink";
import ImageWithFallback from "@/components/ImageWithFallback";
import ProductPrice from "@/components/ProductPrice";
import { buttonLook } from "@/components/ui/Button";
import { CARD_SURFACE } from "@/components/ui/cardSurface";
import DotFacts from "@/components/ui/DotFacts";
import { IMAGE_RATIOS } from "@/lib/cloudinary";
import { hebrewLang } from "@/lib/hebrew-lang";
import { productDietKeys } from "@/lib/product-diet-keys";
import { useCityLabel } from "@/lib/place-names-context";
import { useOfferWords } from "@/lib/use-offer-words";

/** @param {{ item: import("@/lib/surprise-deck").DeckItem, onOpen: () => void }} props */
export default function DeckCardFace({ item, onOpen }) {
  const t = useTranslations("surprise");
  const tDiet = useTranslations("producer.detail.sections.products.diet");
  const words = useOfferWords();
  const cityLabel = useCityLabel();
  const { entry, product } = item;
  const few = entry && words.few(entry);
  // Only these two: the others need a sentence beside them (docs/features/surprise.md).
  const diet = productDietKeys(product).find((key) => key === "vegan" || key === "vegetarian");
  const price = product ? <ProductPrice product={product} /> : words.price(entry);
  return (
    <div className={`${CARD_SURFACE} flex h-full flex-col border border-border`}>
      <div className="relative min-h-24 flex-1">
        <ImageWithFallback src={item.image ?? undefined} alt="" fill loading="eager" draggable={false}
          aspectRatio={IMAGE_RATIOS.square} optimizeWidth={828} sizes="(min-width: 640px) 384px, 100vw"
          seedKey={item.business} className="object-cover" />
        {entry && (
          <span className="absolute bottom-3 start-3 rounded-full bg-surface px-3 py-1 text-sm font-medium text-text">{words.category(entry)}</span>
        )}
      </div>
      <div className="flex flex-col gap-1 p-4">
        <p className="font-headline-md text-xl font-bold leading-snug text-text line-clamp-2" lang={hebrewLang(item.title)}><bdi>{item.title}</bdi></p>
        <DotFacts className="text-sm text-fg-muted" facts={[item.who, cityLabel(item.city)].filter(Boolean)} />
        {few && <p className="text-sm font-semibold text-text">{few}</p>}
        {/* A deal's extra lines are on the business page; the card keeps one height. */}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-base [&_.block]:hidden">
          {price && <p className="font-semibold text-text">{price}</p>}
          {entry && <p className="text-sm font-medium text-primary">{words.when(entry)}</p>}
          {diet && <p className="text-sm text-fg-muted">{tDiet(diet)}</p>}
        </div>
        <BusinessLink href={item.href} draggable={false} onClick={onOpen} data-testid="deck-open" className={`${buttonLook("secondary", "md")} mt-2 w-full`}>
          {t(`open.${item.type}`)}
        </BusinessLink>
      </div>
    </div>
  );
}
