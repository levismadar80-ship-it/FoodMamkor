// @ts-check
"use client";

/** MEH-4467: the three failures of ordering a buyer could not see — a price
 * that did not load, a refused send below the fold, a menu that did not load. */
import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";

/** The server's own words when it sent some; otherwise «try again» and a button.
 * @param {{ text: string | null, onRetry: () => void }} props */
export function QuoteError({ text, onRetry }) {
  const t = useTranslations("error");
  const sheet = useTranslations("producer.detail.order_sheet");
  if (text) return <InlineMessage tone="error" className="mt-3">{text}</InlineMessage>;
  return <Failed message={sheet("quote_failed")} retry={t("retry")} onRetry={onRetry} testId="order-quote-failed" />;
}

/** A refused send, brought into view: the sheet's footer covers its bottom.
 * `pricing`: the sum above is being read again. It is taller once it is back
 * and pushes the message under the footer, so it is brought into view again,
 * once: a later edit of the cart must not pull the sheet to an old message.
 * @param {{ text: string | null, pricing?: boolean }} props */
export function SendError({ text, pricing = false }) {
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const shown = useRef(/** @type {string | null} */ (null));
  const again = useRef(false);
  useEffect(() => {
    const fresh = text !== shown.current;
    shown.current = text;
    if (!text) return;
    if (fresh) again.current = pricing;
    else if (pricing || !again.current) return;
    else again.current = false;
    box.current?.scrollIntoView?.({ block: "center" });
    if (fresh) box.current?.focus({ preventScroll: true });
  }, [text, pricing]);
  if (!text) return null;
  return (
    <div ref={box} tabIndex={-1} className="mt-3 focus-ring rounded-lg" data-testid="order-send-error">
      <InlineMessage tone="error">{text}</InlineMessage>
    </div>
  );
}

/** The business takes orders but its menu did not load.
 * @param {{ onRetry: () => void }} props */
export function MenuFailed({ onRetry }) {
  const t = useTranslations("error");
  const sheet = useTranslations("producer.detail.order_sheet");
  return <Failed message={sheet("menu_failed")} retry={t("retry")} onRetry={onRetry} testId="order-menu-failed" />;
}

/** @param {{ message: string, retry: string, onRetry: () => void, testId: string }} props */
function Failed({ message, retry, onRetry, testId }) {
  return (
    <div className="mt-3 mb-4 space-y-2" data-testid={testId}>
      <InlineMessage tone="error">{message}</InlineMessage>
      <Button type="button" variant="outlined" size="sm" onClick={onRetry}>{retry}</Button>
    </div>
  );
}
