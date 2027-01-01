import type { Page } from "@playwright/test";

export type LineResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { dots: number; titles: number };
};
export function lineChecks(page: Page): Promise<LineResult>;
