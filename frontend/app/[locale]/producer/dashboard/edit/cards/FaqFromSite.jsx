"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/FaqFromSite
 * Purpose:  Bring the questions a business already answered on its own website:
 *           one button reads the site, and each question found opens in the
 *           form, to read, change and save.
 * Touches:  POST /producers/me/faqs/from-site (reads only).
 * Does NOT: save anything (FaqCard.jsx's form does, one question at a time), or
 *           take an address: the site is the one on her page.
 * Related:  ./FaqCard.jsx (the one user) · backend/app/services/faq_site_import.py.
 * History:  MEH-3506 (creation).
 *
 * States: the button · reading · 1 / many found (a row leaves the list once its
 * question is saved; after the last one the button is back) · nothing found ·
 * all of them are here already · the site could not be read.
 */

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { DownloadSimple } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage, errorKind } from "@/lib/errors";
import { useFocusWhenLost } from "@/lib/use-focus-when-lost";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import LongWaitNote from "@/components/ui/LongWaitNote";
import Pressable from "@/components/ui/Pressable";

/** @typedef {{ question: string, answer: string, shortened: boolean }} SiteFaq */

// Up to two pages of a slow site, 20 seconds each (outside_fetch.py TOTAL_S).
const READ_TIMEOUT_MS = 45000;
const NOTES = { none: "from_site_none", all_here: "from_site_all_here" };

/**
 * @param {{ taken: SiteFaq[], locked: boolean, onPick: (row: SiteFaq) => void }} props
 *   taken — rows already saved from this list.
 */
export default function FaqFromSite({ taken, locked, onPick }) {
  const t = useTranslations("dashboard.producer.faq");
  const tWait = useTranslations("long_wait");
  const [reading, setReading] = useState(false);
  const [rows, setRows] = useState(/** @type {SiteFaq[]} */ ([]));
  const [note, setNote] = useState(/** @type {string | null} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const focusNext = useFocusWhenLost(box);
  const left = rows.filter((row) => !taken.includes(row));

  const read = async () => {
    setNote(null);
    setError(null);
    setReading(true);
    try {
      const { data } = await api.post("/producers/me/faqs/from-site", null, { timeout: READ_TIMEOUT_MS });
      const items = Array.isArray(data?.items) ? data.items : [];
      setRows(items);
      if (items.length > 0) focusNext("site-pick"); // the button that was pressed is gone
      if (items.length === 0) setNote(NOTES[/** @type {keyof typeof NOTES} */ (data?.status)] ?? "from_site_unread");
    } catch (/** @type {any} */ err) {
      // Not the site's fault. This card has its own words for the limiter's 429.
      setError(errorKind(err) === "rate_limit" ? t("from_site_limit") : detailToMessage(err.response?.data?.detail) || t("from_site_error"));
    } finally {
      setReading(false);
    }
  };

  if (left.length === 0) {
    return (
      <div className="mb-3" data-testid="faq-from-site">
        <Button variant="text" size="sm" onClick={read} loading={reading} loadingText={tWait("reading_site")} disabled={locked} data-testid="faq-from-site-read">
          <DownloadSimple size={16} aria-hidden="true" />
          {t("from_site_cta")}
        </Button>
        {reading && <LongWaitNote className="mt-2" />}
        {error && <InlineMessage tone="error" size="xs" className="mt-2">{error}</InlineMessage>}
        {note && <InlineMessage tone="info" size="xs" className="mt-2">{t(note)}</InlineMessage>}
      </div>
    );
  }

  return (
    <div ref={box} className="mb-3" data-testid="faq-from-site">
      <InlineMessage tone="info" size="xs">{t("from_site_found", { count: left.length })}</InlineMessage>
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {left.map((row) => (
          <li key={row.question} className="flex items-center gap-3 py-2" data-testid="faq-site-row">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium break-words">{row.question}</p>
              <p className="text-xs text-fg-muted break-words line-clamp-2">{row.answer}</p>
            </div>
            <Pressable
              tapArea
              data-focus="site-pick"
              onClick={() => onPick(row)}
              disabled={locked}
              aria-label={t("from_site_pick_aria", { question: row.question })}
              className="shrink-0 text-xs text-primary text-link min-h-touch min-w-touch disabled:opacity-50 disabled:cursor-not-allowed"
              data-testid="faq-site-pick"
            >
              {t("from_site_pick")}
            </Pressable>
          </li>
        ))}
      </ul>
    </div>
  );
}
