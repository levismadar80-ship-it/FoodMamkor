// @ts-check
/**
 * Module:   provider-button
 * Purpose:  The box of a sign-in button with a mark on it (Google, Apple, the
 *           fingerprint): one height, corner and gap, so they stand as one
 *           list. Apple's own rules ask for black and white; the rest is ours.
 * Related:  ui/GoogleButton.jsx, ui/AppleButton.jsx, components/PasskeyLoginButton.jsx
 * History:  MEH-4821 (creation: three heights and two gaps).
 */
const BOX = "flex w-full min-h-[48px] items-center justify-center gap-2.5 rounded-sm px-3 font-medium transition disabled:opacity-50 focus-ring";

export const PROVIDER_BUTTON = `${BOX} border border-border bg-surface text-text hover:bg-background-alt`;
export const PROVIDER_BUTTON_APPLE = `${BOX} bg-black text-white hover:bg-gray-900`;
