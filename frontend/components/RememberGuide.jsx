// @ts-check
"use client";
/**
 * Module:   RememberGuide
 * Purpose:  Notes in this browser that a business guide was opened, so the
 *           dashboard's search stops recommending it.
 * Does NOT: draw anything, or tell the server.
 * Related:  lib/guide-suggestions.js (rememberGuide), components/GuideArticle.jsx
 *           and the /join guide pages (mount).
 * History:  26/12/2026 (creation; Sapir approved). Refs MEH-4467.
 */
import { useEffect } from "react";
import { rememberGuide } from "@/lib/guide-suggestions";

/** @param {{ href: string }} props the guide's address, without the locale */
export default function RememberGuide({ href }) {
  useEffect(() => rememberGuide(href), [href]);
  return null;
}
