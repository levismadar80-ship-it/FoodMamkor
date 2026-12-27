// @ts-check
/**
 * Module:   LongWaitNote
 * Purpose:  Under a button whose work can run for tens of seconds: how long it
 *           can take, and to keep the page open (MEH-4316, Sapir 27/12/2026).
 *           Render it only while the work runs.
 * Does NOT: guess how much is left. No percent and no «almost done»: the
 *           server answers once, at the end. `part` is the one count we do
 *           know, for files read in several requests.
 * Why:      «up to a minute» is a promise. Every caller's request must be cut
 *           by then: the reading of a menu or a photo at 60 s (backend
 *           AI_HTTP_TIMEOUT_S; the upload before it is extra on a weak
 *           connection), a site scan at 45 s (the callers' timeout).
 *           LongWaitNote.test.jsx checks both.
 * Related:  components/MenuImport.jsx · components/join/PresenceOpening.jsx ·
 *           app/[locale]/register/producer/steps/ImportOpener.jsx ·
 *           app/[locale]/producer/dashboard/edit/cards/FaqFromSite.jsx ·
 *           components/FormFillBox.jsx · components/pricing/PricingAiFill.jsx
 *
 * @example
 * {busy && <LongWaitNote />}
 */
import { useTranslations } from "next-intl";
import InlineMessage from "@/components/ui/InlineMessage";

/** @param {{ part?: { n: number, total: number }, className?: string }} props `part`: which request of how many. */
export default function LongWaitNote({ part = { n: 1, total: 1 }, className = "" }) {
  const t = useTranslations("long_wait");
  return (
    <InlineMessage tone="info" size="sm" className={className} data-testid="long-wait-note">
      {/* The button shows the count; here a screen reader hears each new part. */}
      {part.total > 1 && <span className="sr-only">{t("reading_part", part)} </span>}
      {t(part.total > 1 ? "each_part" : "minute")}
    </InlineMessage>
  );
}
