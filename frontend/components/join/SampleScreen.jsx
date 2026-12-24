// @ts-check
import Image from "next/image";

/**
 * Module:   join/SampleScreen
 * Purpose:  A real screen of the demo business, with the mark that it is a
 *           sample under it. The mark is part of the picture: nobody may take
 *           the demo bakery for a real one, so it is not optional.
 * Does NOT: hold the pictures (public/join/**) or the words.
 * Related:  components/join/ToolGuide.jsx · app/[locale]/join/for/[type]/page.js ·
 *           app/[locale]/about/for-businesses/page.js
 * History:  MEH-4467 (creation, 24/12/2026).
 */

/** The demo shop's own page, cut where a section ends. */
export const SHOP_SCREENS = {
  top: { src: "/join/shop/top.webp", width: 780, height: 943 },
  products: { src: "/join/shop/products.webp", width: 780, height: 1241 },
};

/**
 * @param {{
 *   screen: { src: string, width: number, height: number },
 *   alt: string, label: string, priority?: boolean, className?: string, testId?: string,
 *   frameClassName?: string,
 * }} props
 *   frameClassName: a height for a picture shown only from its top down.
 */
export default function SampleScreen({ screen, alt, label, priority = false, className = "", testId, frameClassName = "" }) {
  return (
    <figure className={className} data-testid={testId}>
      <div className={`overflow-hidden rounded-lg border border-border bg-surface-card ${frameClassName}`}>
        <Image src={screen.src} width={screen.width} height={screen.height} alt={alt} priority={priority} sizes="(max-width: 768px) 100vw, 390px" className="block h-auto w-full" />
      </div>
      <figcaption className="mt-2 text-xs text-fg-muted">{label}</figcaption>
    </figure>
  );
}
