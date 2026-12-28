// @ts-check
"use client";

/**
 * Module:   ui/ResendCode
 * Purpose:  The one slot of «send a code»: the send button, «send again» once
 *           a code went out, and while a new one must wait, a plain line in
 *           the button's box, so nothing jumps and there is no dead button.
 * Used by:  no screen yet (claim/ClaimPhoneCode, PhoneVerifyCard).
 * Does NOT: run the clock, send anything, or announce: the line changes every
 *           second, so it is not a live region.
 * History:  MEH-4467 (28/12/2026)
 */

import Button from "./Button";

/**
 * @param {{
 *   seconds: number,
 *   sent: boolean,
 *   sending: boolean,
 *   onSend: () => void,
 *   sendText: string,
 *   againText: string,
 *   waitText: string,
 *   sendingText: string,
 *   variant?: string,
 *   testId?: string,
 *   className?: string,
 * }} props
 *   seconds: what is left to wait; waitText is that sentence, already filled.
 *   className: place and width only.
 */
export default function ResendCode({ seconds, sent, sending, onSend, sendText, againText, waitText, sendingText, variant = "primary", testId, className = "" }) {
  if (seconds > 0) {
    return (
      <p data-testid={testId} className={`inline-flex min-h-touch items-center justify-center border border-transparent px-3 text-sm font-medium text-fg-muted ${className}`.trim()}>
        {waitText}
      </p>
    );
  }
  return (
    <Button size="sm" variant={variant} loading={sending} loadingText={sendingText} onClick={onSend} data-testid={testId} className={className}>
      {sent ? againText : sendText}
    </Button>
  );
}
