"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/FaqConflict
 * Purpose:  One soft line under an answer that contradicts the page, with a
 *           link to the card where the page's side is edited.
 * Touches:  POST /producers/me/faqs/check (useFaqConflicts).
 * Does NOT: block a save, or show the model's own words: the sentence is ours,
 *           chosen by the subject (backend/app/services/faq_page_check.py SUBJECTS).
 * Related:  ./FaqCard.jsx (the one user) · lib/dashboard-edit-anchors.js.
 * History:  MEH-3506 (creation).
 *
 * States: no conflict (nothing) · one line per answer · closed by the owner
 * (gone until that answer is saved again or the page reloads). A failed check shows nothing.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Warning } from "@phosphor-icons/react";
import api from "@/lib/api";
import { ANCHOR_TO_KEY } from "@/lib/dashboard-edit-anchors";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";

/** Where the page's side of each subject is edited. */
/** @type {Record<string, keyof typeof ANCHOR_TO_KEY>} */
export const SUBJECT_ANCHOR = {
  delivery: "delivery",
  pickup: "locations",
  hours: "hours",
  ordering: "contact-channels",
  payment: "payment-info",
  prices: "products",
  ingredients: "products",
  kashrut: "kashrut",
};

/**
 * Which answers contradict the page, by id. Asked when the card opens with at
 * least one answer (the page may have changed since they were written), and
 * again after every save.
 *
 * @param {boolean} active  the card is open
 * @param {boolean} any     there is an answer to check
 */
export function useFaqConflicts(active, any) {
  const [found, setFound] = useState(/** @type {Record<string, string>} */ ({}));
  const round = useRef(0);
  const closed = useRef(/** @type {Set<string>} */ (new Set()));

  const recheck = useCallback(() => {
    const mine = ++round.current;
    api.post("/producers/me/faqs/check").then((res) => {
      // A newer check, or an answer changed since: this result is old.
      if (mine !== round.current || !Array.isArray(res.data)) return;
      setFound(Object.fromEntries(res.data.map((/** @type {any} */ row) => [row.id, row.subject])));
    }).catch(() => {
      // A hint, not a gate: with no check there is nothing to say.
    });
  }, []);

  const wanted = active && any;
  useEffect(() => {
    if (wanted) recheck();
  }, [wanted, recheck]);

  const drop = (/** @type {string} */ id) => setFound(({ [id]: _gone, ...rest }) => rest);
  return {
    /** The subject an answer contradicts, if any. @param {string} id */
    subjectOf: (id) => (closed.current.has(id) ? undefined : found[id]),
    /** She closed the line: it stays closed while the page is open. @param {string} id */
    close: (id) => {
      closed.current.add(id);
      drop(id);
    },
    /** The answer was saved again: what was said about the old one is gone. @param {string} id */
    saved: (id) => {
      closed.current.delete(id);
      drop(id);
      recheck();
    },
  };
}

/** The address already ends with this anchor: the browser fires no `hashchange`, so say it. @param {string} anchor */
const followAgain = (anchor) => {
  if (window.location.hash === `#${anchor}`) window.dispatchEvent(new HashChangeEvent("hashchange"));
};

/** @param {{ subject: string | undefined, onClose: () => void }} props */
export default function FaqConflict({ subject, onClose }) {
  const t = useTranslations("dashboard.producer.faq");
  const tNew = useTranslations("dashboard.producer.whats_new"); // the shared «סגירה»
  // A subject this version has no words for (a newer server) is skipped.
  const anchor = subject ? SUBJECT_ANCHOR[subject] : undefined;
  if (!anchor) return null;
  const about = t(`conflict_about.${subject}`);
  return (
    <InlineMessage tone="info" size="xs" className="mt-2 flex items-start gap-1.5" data-testid="faq-conflict">
      <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
      <span className="min-w-0">
        {t("conflict", { about })}
        <span className="flex flex-wrap gap-x-4">
          {/* eslint-disable-next-line design-system/no-html-anchor -- a card on this same page; an in-page anchor stays <a> (ui/ExternalLink doc) */}
          <a href={`#${anchor}`} onClick={() => followAgain(anchor)} className="inline-flex items-center min-h-touch text-primary underline focus-ring rounded" data-testid="faq-conflict-link">
            {t("conflict_link", { about })}
          </a>
          <Pressable tapArea onClick={onClose} className="text-fg-muted hover:text-text underline min-h-touch" data-testid="faq-conflict-close">
            {tNew("card_close")}
          </Pressable>
        </span>
      </span>
    </InlineMessage>
  );
}
