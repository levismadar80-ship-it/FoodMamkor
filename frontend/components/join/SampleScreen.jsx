// @ts-check
/**
 * Module:   join/SampleScreen
 * Purpose:  A real screen of a demo business, with the mark that it is a
 *           sample on its top corner. The mark is part of the picture: nobody
 *           may take the demo shop for a real one, so it is not optional.
 * Does NOT: hold the pictures (public/join/**) or the words.
 * Related:  components/join/ToolGuide.jsx · app/[locale]/join/for/[type]/page.js ·
 *           app/[locale]/about/for-businesses/page.js · components/StockFoodPhoto.jsx
 * History:  MEH-4467 (creation, 24/12/2026).
 */
import Image from "next/image";

/** The demo shop's own page, cut where a section ends. */
export const SHOP_SCREENS = {
  top: { src: "/join/shop/front.webp", width: 780, height: 936 },
  products: { src: "/join/shop/product-list.webp", width: 780, height: 1242 },
};

/** «עסק לדוגמה», on the 20px the figure keeps free above its frame, so it hides nothing inside. @param {{ text: string }} props */
export function SampleTag({ text }) {
  return (
    <figcaption className="absolute top-0 start-3 rounded-full border border-border bg-background px-3 py-0.5 text-xs font-medium text-text">
      {text}
    </figcaption>
  );
}

/**
 * @param {{
 *   screen: { src: string, width: number, height: number },
 *   alt: string, label: string, note?: string, priority?: boolean, className?: string, testId?: string,
 *   frameClassName?: string,
 * }} props
 *   note: a line under the screen, for one that is not the customer's.
 *   frameClassName: a height for a picture shown only from its top down.
 */
export default function SampleScreen({ screen, alt, label, note, priority = false, className = "", testId, frameClassName = "" }) {
  return (
    // Narrower than the text on a phone: a phone screen shown at full width
    // reads as the page itself, and its buttons compete with the page's own.
    <div className={`mx-auto w-full max-w-[18rem] md:mx-0 md:max-w-none ${className}`} data-testid={testId}>
      <figure className="relative pt-5">
        <div className={`overflow-hidden rounded-lg border border-border bg-surface-card ${frameClassName}`}>
          <Image src={screen.src} width={screen.width} height={screen.height} alt={alt} priority={priority} sizes="(max-width: 768px) 288px, 390px" className="block h-auto w-full" />
        </div>
        <SampleTag text={label} />
      </figure>
      {note ? <p className="mt-3 text-sm text-text/85">{note}</p> : null}
    </div>
  );
}
