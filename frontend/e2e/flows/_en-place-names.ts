/**
 * Module:   _en-place-names
 * Purpose:  Find a town, a region or an event tag that is still in Hebrew on an
 *           English page.
 * Contract: `hebrewLeft(texts)` returns the runs of Hebrew that are exactly a
 *           known name; [] means clean. What it leaves out, and why, is in the
 *           head of 80-en-place-names.spec.ts.
 * Used by:  80-en-place-names (the public pages) ·
 *           98-owner-dashboard-in-english (the owner's pages)
 * History:  MEH-4467 (moved out of flows/80 when the dashboard reused it).
 */
import type { Page } from "@playwright/test";
// @ts-expect-error -- a JS module; the e2e type check does not read JS files
import { foldPlace } from "../../lib/city-label.js";
import placeNames from "../../data/place-names-en.json";
import serverConstants from "../../lib/server-constants.json";

export const names: Record<string, string> = placeNames.places;
const TAGS = new Set<string>([...serverConstants.event_categories, ...serverConstants.experience_categories].map(([key]) => key as string));

const HEBREW_RUN = /[\u05D0-\u05EA][\u05D0-\u05EA\s"'\u05F3\u05F4\u05BE-]*/g;

const isPlaceOrTag = (run: string) => TAGS.has(run) || Object.hasOwn(names, foldPlace(run));

/**
 * The names an owner gave the pickup points of a business record. A name that is
 * only a town is left out: the page translates it, so it stays checked.
 */
export function pickupLabels(record: { locations?: { label?: string | null }[] | null }): string[] {
  return (record.locations ?? []).map((l) => l.label?.trim() ?? "").filter((label) => label && !Object.hasOwn(names, foldPlace(label)));
}

/** The runs of Hebrew in `texts` that are a town, a region or a tag. */
export function hebrewLeft(texts: string[]): string[] {
  return texts.flatMap((text) =>
    [...text.matchAll(HEBREW_RUN)]
      .filter((run) => !/\d\s*,\s*$/.test(text.slice(0, run.index)))
      .map((run) => run[0].trim())
      .filter(isPlaceOrTag),
  );
}

/** Words of the owner's own on a dashboard page: the Hebrew post to copy, the title of a group buy. */
const OWNERS_WORDS = '[data-testid="story-card-caption"],[data-testid="manage-group-buy-card"] h2';

/** What a visitor reads, without the pickup rows' own names in `labels`. */
export async function shownTexts(page: Page, labels: string[] = []): Promise<string[]> {
  return page.evaluate(({ ownLabels, ownersWords }) => {
    const out: string[] = [];
    // A button's name repeats the title it belongs to («Edit …»).
    const own = [...document.querySelectorAll(ownersWords)].map((el) => el.textContent?.trim() ?? "").filter(Boolean);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement?.closest(`script,style,noscript,${ownersWords}`)) continue;
      if (n.parentElement?.closest('[data-testid="info-pickup"]') && ownLabels.includes((n.textContent ?? "").trim())) continue;
      out.push(n.textContent ?? "");
    }
    out.push(document.title, document.querySelector('meta[name="description"]')?.getAttribute("content") ?? "");
    for (const el of document.querySelectorAll("[aria-label]")) out.push(el.getAttribute("aria-label") ?? "");
    return out.map((text) => own.reduce((left, words) => left.replaceAll(words, ""), text));
  }, { ownLabels: labels, ownersWords: OWNERS_WORDS });
}
