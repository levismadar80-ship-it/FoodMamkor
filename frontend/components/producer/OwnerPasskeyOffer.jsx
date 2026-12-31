// @ts-check
"use client";

/**
 * Module:   OwnerPasskeyOffer
 * Purpose:  «להיכנס בפעם הבאה בלי סיסמה?» on the dashboard home (MEH-4467): one
 *           offer to a business owner who has no device yet, until she closes
 *           it or opens the settings from it.
 * Touches:  GET /auth/owner-passkey (useOwnerPasskeys) · localStorage (the
 *           close, per browser: a device is what is being offered).
 * Does NOT: add the device; that is the card it links to
 *           (components/OwnerPasskeyCard.jsx). Never shown while the server
 *           switch is off or in a browser that cannot.
 * History:  MEH-4467 (creation; mockup and copy approved by Sapir 24/12/2026).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Fingerprint } from "@phosphor-icons/react";
import { useOwnerPasskeys } from "@/components/OwnerPasskeyCard";
import { passkeysSupported } from "@/lib/webauthn";
import { Link } from "@/i18n/navigation";
import Button, { buttonLook } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";

/** How long the dashboard waits for the answer; after that, no offer this visit. */
export const OFFER_WAIT_MS = 1000;
export const PASSKEY_OFFER_KEY = "mehamakor.passkey_offer_closed";

function offerWasClosed() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the dashboard draws nothing before the client has auth, and waits for this answer (`ready`), so nothing moves
    return globalThis.localStorage.getItem(PASSKEY_OFFER_KEY) === "1";
  } catch {
    // cannot read: the offer shows again
    return false;
  }
}

/** `ready`: the answer is known, so the page can draw the offer in its first paint. */
export function usePasskeyOffer() {
  const [asks, setAsks] = useState(() => typeof window !== "undefined" && !offerWasClosed() && passkeysSupported());
  const { data, error } = useOwnerPasskeys({ enabled: asks });
  const waiting = asks && !data && !error;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setAsks(false), OFFER_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  const close = () => {
    try {
      globalThis.localStorage.setItem(PASSKEY_OFFER_KEY, "1");
    } catch {
      // Private mode: the offer comes back next visit, nothing breaks.
    }
    setAsks(false);
  };
  return {
    ready: !waiting,
    show: asks && Boolean(data?.enabled) && data?.passkeys.length === 0 && Boolean(data?.proofs.length),
    close,
  };
}

/** @param {{ onClose: () => void }} props */
export default function OwnerPasskeyOffer({ onClose }) {
  const t = useTranslations("dashboard.producer.passkey_offer");
  const tOrders = useTranslations("dashboard.producer.orders.intro");
  return (
    <Card
      as="section"
      aria-labelledby="passkey-offer-heading"
      className="mb-6 flex gap-3"
      data-testid="passkey-offer"
    >
      <Fingerprint size={24} className="shrink-0 text-primary" aria-hidden="true" />
      <div className="min-w-0">
        <Heading level={2} size={4} id="passkey-offer-heading">{t("heading")}</Heading>
        <p className="mt-1 text-sm text-fg-muted">{t("body")}</p>
        <div className="mt-3 flex items-center gap-2">
          <Link href="/settings?tab=security" onClick={onClose} className={buttonLook("primary", "sm")}>{t("cta")}</Link>
          <Button size="sm" variant="text" onClick={onClose}>{tOrders("later")}</Button>
        </div>
      </div>
    </Card>
  );
}
