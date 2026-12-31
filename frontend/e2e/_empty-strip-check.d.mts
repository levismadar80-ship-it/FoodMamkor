import type { Page } from "@playwright/test";

/** See _empty-strip-check.mjs (MEH-2441). */
export type EmptyStripResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { bands: number };
};
export function emptyStripChecks(page: Page): Promise<EmptyStripResult>;
