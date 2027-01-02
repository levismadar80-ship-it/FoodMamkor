/**
 * Module:   sweep-pages
 * Purpose:  The pages a check walks, taken from axe-routes.ts (the one list of
 *           the site's pages) and not written again in the check. A new page
 *           enters every sweep below by itself; until this file each sweep held
 *           its own list, and a page added later was in none of them.
 * How:      sweepPages(name, role) = every fixed address of the role, minus
 *           NOT_YET[name][role]: the pages that check does not open yet. To
 *           cover a page, delete its row and run the check on it. A sweep that
 *           goes over pagesOf(role) itself asks opens(name, role, route).
 * Does NOT: open a page whose address is built from a feed (axe-routes `api`):
 *           _every-page.ts resolvePath does that, inside a test.
 * Related:  axe-routes.ts · AxeRouteCoverage.test.js (a page in no list fails) ·
 *           SweepPages.test.js (NOT_YET only shrinks; no new list by hand)
 */
import { fixedPages, type SweepRole } from "./axe-routes";

/** Pages a check does not open yet, each list only gets shorter. */
export const NOT_YET = {
  // Measured on every page, in one visit (flows/_page-looks.ts).
  "small-targets": {},
  "cut-labels": {},
  "heading-space": {},
  "tablet-overflow": {},
  "dark-contrast": {},
  "repeated-copy": {},
  "repeated-cards": {},
  "uneven-fields": {},
  "icon-alone": {},
  "empty-strip": {},
  "entity-card": {},
  // flows/101-every-page-in-english.spec.ts
  english: {},
  // flows/69-viewport-parity.spec.ts
  "phone-desktop-parity": {},
  // flows/43-site-sanity.spec.ts
  "type-and-overflow": {},
  // flows/100-assistant-on-every-page.spec.ts
  assistant: {},
} satisfies Record<string, Partial<Record<SweepRole, string[]>>>;

export type Sweep = keyof typeof NOT_YET;

/** What flows/_page-looks.ts measures. */
export const LOOKS = ["small-targets", "cut-labels", "heading-space", "tablet-overflow", "dark-contrast", "repeated-copy", "repeated-cards", "uneven-fields", "icon-alone", "empty-strip", "entity-card"] as const satisfies Sweep[];

const leftOut = (sweep: Sweep, role: SweepRole): string[] => (NOT_YET[sweep] as Partial<Record<SweepRole, string[]>>)[role] ?? [];

/** Whether the sweep holds this page of axe-routes.ts, a page built from a feed included. */
export const opens = (sweep: Sweep, role: SweepRole, route: string): boolean => !leftOut(sweep, role).includes(route);

export function sweepPages(sweep: Sweep, role: SweepRole = "guest"): string[] {
  return fixedPages(role).filter((page) => opens(sweep, role, page));
}
