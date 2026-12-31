// @ts-check
/**
 * Module:   join/SampleScreen
 * Purpose:  A real screen of a demo business, with the mark that it is a
 *           sample on its top corner. The mark is part of the picture: nobody
 *           may take the demo shop for a real one, so it is not optional.
 * Does NOT: hold the pictures (public/join/**) or the words.
 * Related:  components/join/ToolGuide.jsx · app/[locale]/join/for/[type]/page.js ·
 *           app/[locale]/about/for-businesses/page.js
 * History:  MEH-4467 (creation, 24/12/2026).
 */
import Image from "next/image";
import PRODUCT_SHOTS from "@/lib/product-shots.json";
import { uiNames } from "@/components/ui/UiNames";

/** The top of a demo shop's own page, and one shop's product list. */
export const SHOP_SCREENS = {
  bakery: PRODUCT_SHOTS["shop-bakery-front"],
  spices: PRODUCT_SHOTS["shop-spices-front"],
  spicesProducts: PRODUCT_SHOTS["shop-spices-products"],
};

/** «עסק לדוגמה», on the 20px the figure keeps free above its frame, so it hides nothing inside. @param {{ text: string }} props */
function SampleTag({ text }) {
  return (
    <figcaption className="absolute top-0 start-3 rounded-full border border-border bg-background px-3 py-0.5 text-compact font-medium text-text">
      {uiNames(text)}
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
    // Narrower than the text on a phone, so it does not read as the page itself.
    // The screens are taken at this width (320px), so their text keeps its size.
    <div className={`mx-auto w-full max-w-[20rem] md:mx-0 md:max-w-none ${className}`} data-testid={testId}>
      <figure className="relative pt-5">
        <div className={`overflow-hidden rounded-lg border border-border bg-surface-card ${frameClassName}`}>
          <Image src={screen.src} width={screen.width} height={screen.height} alt={alt} priority={priority} sizes="(max-width: 768px) 320px, 390px" className="block h-auto w-full" />
        </div>
        <SampleTag text={label} />
      </figure>
      {note ? <p className="mt-3 text-sm text-text/85">{uiNames(note)}</p> : null}
    </div>
  );
}
