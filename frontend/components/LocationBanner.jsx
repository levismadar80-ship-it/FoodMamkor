// @ts-check
"use client";

import { useEffect, useState } from "react";
import { MapPin, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { COOKIE_CONSENT_EVENT, hasCookieConsent } from "@/lib/cookie-consent";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";

const DISMISS_KEY = "location_banner_dismissed";

// MEH-2634: 3s → 8s. At 3s the city prompt still landed on a visitor who was
// reading the hero for the first time: cookie consent is usually answered in
// the first second or two, so the gate below passed almost immediately and the
// banner opened while the hero was still being read.
// Exported so the specs spend a timer budget DERIVED from this value instead
// of restating it — a test that hardcodes 3500ms against an 8000ms reveal goes
// green for the wrong reason (nothing rendered because the clock never reached
// the timer), which is exactly how this change was first caught.
export const REVEAL_DELAY_MS = 8000;

export default function LocationBanner({ hasCity, onOpenModal, suppressed = false }) {
  const t = useTranslations("location.banner");
  const [visible, setVisible] = useState(false);

  // MEH-2394: one prompt at a time. On a first visit this banner used to
  // appear 3 s in, while the cookie banner was still open — two green boxes
  // asking for a decision before any content (and the coach-mark tour made a
  // third). The reveal timer is armed only once cookie consent exists: read
  // from localStorage when it is already there, else on the "cookie-consent"
  // event CookieBanner.jsx dispatches on accept (contract: lib/cookie-consent.js).
  // Intended consequence: a visitor who never answers the cookie banner never
  // sees the city prompt either — one open question on screen, not two.
  useEffect(() => {
    if (hasCity) return;
    // eslint-disable-next-line no-restricted-syntax -- the banner is revealed on purpose after a delay (MEH-41 / MEH-55); a probe measured CLS 0.025 with it shown, under 0.1 (MEH-3858, 25/11; spec 50 seeds it dismissed)
    if (sessionStorage.getItem(DISMISS_KEY)) return;
    let timer;
    const arm = () => {
      timer = setTimeout(() => setVisible(true), REVEAL_DELAY_MS);
    };
    if (hasCookieConsent()) arm();
    else window.addEventListener(COOKIE_CONSENT_EVENT, arm, { once: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener(COOKIE_CONSENT_EVENT, arm);
    };
  }, [hasCity]);

  // MEH-879: lowest banner precedence — `suppressed` (Friday or Holiday is
  // showing) forces null so at most one banner occupies the slot.
  if (suppressed || !visible || hasCity) return null;

  const dismiss = () => {
    setVisible(false);
    try { sessionStorage.setItem(DISMISS_KEY, "1"); } catch {}
  };

  return (
    <div
      // MEH-3986: flex-wrap + a text column that keeps 10rem — at 200% text on a
      // 375 phone the CTA row used to stay beside the text, squeeze it to one
      // word per line and paint the button over it. Now it drops to its own line.
      data-testid="location-banner"
      // MEH-4353: token classes, not COLOR hex inline, so dark mode reaches it.
      className="mx-4 md:mx-auto max-w-3xl mb-6 flex flex-wrap items-start justify-between gap-3 rounded-md px-4 py-3 bg-green-50 text-primary"
      role="status"
    >
      <div className="flex items-start gap-2 min-w-0 flex-1 basis-40">
        <MapPin size={20} weight="fill" className="shrink-0 mt-0.5" aria-hidden="true" />
        {/* MEH-233: was `truncate` — clipped the Hebrew prompt next to the
            shrink-0 CTA on mobile (≤390px). Wrap to 2 lines instead. */}
        <p className="text-sm font-medium">
          {t("message")}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0 ms-auto">
        <Button
          type="button"
          onClick={onOpenModal}
          variant="primary" size="sm" className="whitespace-nowrap"
        >
          {t("choose_city")}
        </Button>
        <IconButton
          type="button"
          onClick={dismiss}
          className="w-11 h-11 rounded-full hover:bg-primary/10 flex items-center justify-center transition"
          label={t("close_aria")}
        >
          <X size={14} weight="bold" />
        </IconButton>
      </div>
    </div>
  );
}
