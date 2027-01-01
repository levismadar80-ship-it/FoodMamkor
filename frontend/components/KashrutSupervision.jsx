// @ts-check
"use client";

/**
 * Module:   KashrutSupervision
 * Purpose:  «מי משגיח» (MEH-4467): the words that name a business's supervising
 *           bodies, beside a checked rabbinate certificate or without one.
 * Does NOT: say «כשר» (KashrutBadgeStrip.jsx does, from the rabbinate's
 *           certificate), or show the body's document or its logo: both stay
 *           with the admin.
 * Related:  backend/app/services/kashrut_supervision.py (what is live today) ·
 *           app/[locale]/producer/[id]/components/ProducerHeader.jsx ·
 *           components/FilterSheet.jsx and DiscoveryAppliedFilters.jsx (the note).
 */

import { useFormatter, useTranslations } from "next-intl";
import { SUPERVISOR_CODES } from "@/lib/filter-taxonomy";

/**
 * @typedef {{ bodies: { code: string, name: string }[], kosher_shown: boolean }} Supervision
 */

/** @param {Supervision["bodies"]} bodies */
function useBodyNames(bodies) {
  const t = useTranslations("kashrut.supervisors");
  const format = useFormatter();
  // A name typed for a body off the list is shown as typed, in both languages.
  return format.list(bodies.map((b) => (SUPERVISOR_CODES.includes(b.code) ? t(b.code) : b.name)));
}

/**
 * «בהשגחת …», the last fact of the checked «כשר» line. The caller draws it only
 * when `kosher_shown`.
 * @param {{ supervision: Supervision }} props
 */
export function SupervisedBy({ supervision }) {
  const t = useTranslations("kashrut.supervision");
  const names = useBodyNames(supervision.bodies);
  return <span data-testid="kashrut-supervised-by">{t("with_rabbinate", { names })}</span>;
}

/**
 * A supervising body with no rabbinate certificate beside it. A plain sentence,
 * not a tag: it says what there is and what there is not.
 * @param {{ supervision: Supervision }} props
 */
export function SupervisionSentence({ supervision }) {
  const t = useTranslations("kashrut.supervision");
  const names = useBodyNames(supervision.bodies);
  return (
    <p className="mt-2 text-sm text-text" data-testid="producer-header-supervision">
      {t("no_rabbinate", { names, count: supervision.bodies.length })}
    </p>
  );
}

/**
 * The line about the «השגחה של בד״ץ או רב» choices, and beside a picked one.
 * @param {{ id?: string, className?: string }} props
 */
export function SupervisorFilterNote({ id, className = "" }) {
  const t = useTranslations("kashrut");
  return (
    <p id={id} data-testid="supervisor-filter-note" className={`m-0 text-xs text-fg-muted ${className}`}>
      {t("supervision.filter_note")}
    </p>
  );
}
