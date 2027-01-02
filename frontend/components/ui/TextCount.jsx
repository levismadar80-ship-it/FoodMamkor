"use client";
// @ts-check

/**
 * Module:   TextCount
 * Purpose:  «450/500» under a long text box, from 90% of its limit on, so that
 *           typing does not stop (or a paste get cut) without a word.
 * Does NOT: cut the text: maxLength or lib/server-text-limit.js does.
 * Related:  ui/Textarea.jsx (the only place that draws it).
 * History:  MEH-4821 (GOV.UK «Character count», its threshold).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

const NEAR = 0.9;
/** A screen reader hears the count after a pause, not on each letter. */
const SAY_AFTER_MS = 1000;

/** @param {number} count @param {number} max */
export const isNearLimit = (count, max) => max > 0 && count >= max * NEAR;

/** @param {{ count: number, max: number }} props */
export default function TextCount({ count, max }) {
  const t = useTranslations("a11y");
  const [said, setSaid] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSaid(t("text_count", { count, max })), SAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [count, max, t]);
  return (
    <span className="relative block text-end text-xs text-fg-muted" data-testid="text-count">
      <bdi dir="ltr" aria-hidden="true" className="tabular-nums">{count}/{max}</bdi>
      <span className="sr-only" role="status">{said}</span>
    </span>
  );
}
