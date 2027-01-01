// @ts-check
/**
 * The look of the one «פותחים חנות» button on the pages that ask a business to
 * join (/join, its type pages, /join/pricing, /about/for-businesses). A server
 * page cannot call ui/Button's buttonLook (a client module), so each page had
 * written its own classes, and the button had three shapes (sweep, 22/12).
 * It lives under components/ because Tailwind reads classes only from app/ and
 * components/ (tailwind.config content): in lib/ the button lost its padding.
 * On a phone it is as wide as the text on every one of them (Sapir 29/12).
 * Guard: __tests__/JoinCtaLook.test.js.
 */
export const JOIN_CTA =
  "inline-flex items-center justify-center gap-2 rounded-full min-h-[52px] w-full md:w-auto md:min-w-[200px] px-10 text-lg font-semibold bg-action-primary hover:bg-action-primary-hover active:bg-action-primary-hover text-white border border-transparent transition-colors duration-fast ease-quart focus-ring";
