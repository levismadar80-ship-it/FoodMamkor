// @ts-check
"use client";

/**
 * Module:   useDismissedHints
 * Purpose:  The dashboard tips an owner marked «לא רלוונטי לעסק שלנו» — the
 *           questions customers ask (CustomerQuestions.jsx) and the recommended
 *           «לשפר את העמוד» rows (ProfileCompletenessCard.jsx).
 * Touches:  PUT /producers/me/dismissed-hints (backend/app/routers/producer_me.py).
 *           The server keeps the list, so it holds on every device and the
 *           monthly email skips it too (Sapir 08/12/2026).
 * States:   Starts from /producers/me (`dismissed_hints`,
 *           `customer_questions_missing`). A failed save leaves the tip shown
 *           and sets `failed`.
 * History:  MEH-4463, 08/12/2026.
 */

import { useEffect, useState } from "react";
import api from "@/lib/api";

/** @param {any} producer */
export default function useDismissedHints(producer) {
  const [hints, setHints] = useState(
    /** @type {string[]} */ (Array.isArray(producer?.dismissed_hints) ? producer.dismissed_hints : []),
  );
  const [missingQuestions, setMissingQuestions] = useState(
    /** @type {string[]} */ (producer?.customer_questions_missing || []),
  );
  // The key hidden last, for its «ביטול» line. One slot for the whole card,
  // so «להחזיר את מה שהסתרתם» clears the notice of a question and a row alike.
  const [lastHidden, setLastHidden] = useState(/** @type {string | null} */ (null));
  const [failed, setFailed] = useState(false);

  // A fresh /producers/me (e.g. after a save elsewhere on the dashboard)
  // replaces what this hook started from.
  const seedMissing = producer?.customer_questions_missing;
  const seedHints = producer?.dismissed_hints;
  useEffect(() => {
    if (Array.isArray(seedMissing)) setMissingQuestions(seedMissing);
    if (Array.isArray(seedHints)) setHints(seedHints);
  }, [seedMissing, seedHints]);

  /** @param {string[]} keys @param {boolean} dismissed */
  const setMany = async (keys, dismissed) => {
    setFailed(false);
    try {
      for (const key of keys) {
        const res = await api.put("/producers/me/dismissed-hints", { key, dismissed });
        // After every success, so a later failure leaves the screen true to
        // what the server already holds.
        setHints(res.data.dismissed_hints);
        setMissingQuestions(res.data.customer_questions_missing);
      }
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };

  return {
    hints,
    missingQuestions,
    failed,
    lastHidden,
    /** @param {string} key */
    isDismissed: (key) => hints.includes(key),
    /** Hide one tip; on success it becomes `lastHidden`. @param {string} key */
    hide: async (key) => {
      const ok = await setMany([key], true);
      if (ok) setLastHidden(key);
      return ok;
    },
    /** «ביטול» for the tip hidden last. */
    undo: async () => {
      if (!lastHidden) return false;
      const ok = await setMany([lastHidden], false);
      if (ok) setLastHidden(null);
      return ok;
    },
    /** «להחזיר את מה שהסתרתם»: bring back every hidden tip. */
    restoreAll: async () => {
      setLastHidden(null);
      return setMany([...hints], false);
    },
  };
}
