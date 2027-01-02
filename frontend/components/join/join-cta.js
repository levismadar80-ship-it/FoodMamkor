// @ts-check
import { buttonLook } from "@/components/ui/button-look";

/**
 * The look of the one «פותחים חנות» button on the pages that ask a business to
 * join (/join, its type pages, /join/pricing, /about/for-businesses). Each page had
 * written its own classes, and the button had three shapes (sweep, 22/12);
 * since MEH-4821 it is ui/button-look in its largest size.
 * It lives under components/ because Tailwind reads classes only from app/ and
 * components/ (tailwind.config content): in lib/ the button lost its padding.
 * On a phone it is as wide as the text on every one of them (Sapir 29/12).
 * Guard: __tests__/JoinCtaLook.test.js.
 */
export const JOIN_CTA = `w-full md:w-auto md:min-w-[200px] ${buttonLook("primary", "xl")}`;
