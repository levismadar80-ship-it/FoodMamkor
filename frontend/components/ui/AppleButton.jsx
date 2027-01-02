"use client";
// @ts-check
/**
 * Module:   AppleButton
 * Purpose:  «Continue with Apple», drawn once: sign-in, a business's sign-up
 *           and the question before a sensitive step.
 * Does NOT: open Apple's window (the caller's onClick does).
 * Related:  ui/GoogleButton.jsx, ui/provider-button.js
 * History:  MEH-4821 (creation: two of the three had the mark, one did not).
 */
import Pressable from "./Pressable";
import { PROVIDER_BUTTON_APPLE } from "./provider-button";

/** @param {{ label: string, onClick: () => void, [key: string]: unknown }} props */
export default function AppleButton({ label, ...rest }) {
  return (
    <Pressable type="button" spinnerSize={22} {...rest} className={PROVIDER_BUTTON_APPLE}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
      </svg>
      <span>{label}</span>
    </Pressable>
  );
}
