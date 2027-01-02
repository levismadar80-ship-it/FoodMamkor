import type { Page } from "@playwright/test";
import type { EmptyStripResult } from "./_empty-strip-check.mjs";
import type { LineResult } from "./_line-checks.mjs";

/** See _screen-checks.mjs (MEH-3816). */
export function waitForLoadedState(page: Page, timeout?: number): Promise<boolean>;
export type LayoutFinding = { check: number; checkName: string; severity: string; detail: string };
export function runLayoutChecks(
  page: Page,
  viewportName: string,
): Promise<{ docW: number; W: number; H: number; viewport: string; out: LayoutFinding[] }>;
export function imageChecks(page: Page): Promise<{ broken: string[]; noAlt: string[] }>;
export function axeChecks(
  page: Page,
): Promise<{ id: string; impact: string; count: number; sample: string[] }[]>;
export type DiscoveryResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { cls: number | null; firstScreenControls: number; searchFields: number };
};
export function discoveryChecks(page: Page): Promise<DiscoveryResult>;
export type PlacementResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: {
    measured: boolean;
    keyActions: { kind: string; y: number; screens: number; sideEmptyFrom: number | null }[];
  };
};
export function placementChecks(page: Page): Promise<PlacementResult>;
export type NumberRowResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { numbers: number };
};
export function numberRowChecks(page: Page): Promise<NumberRowResult>;
export type LoneButtonResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { measured: boolean; controls: number };
};
export function loneButtonChecks(page: Page): Promise<LoneButtonResult>;
export type ButtonGroupResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { buttons: number };
};
export function buttonGroupChecks(page: Page): Promise<ButtonGroupResult>;
export type NavRowResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { names: number };
};
export function navRowChecks(page: Page): Promise<NavRowResult>;
export type RepeatedFactResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { blocks: number };
};
export function repeatedFactChecks(page: Page): Promise<RepeatedFactResult>;
export type RepeatedCardResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { cards: number; rows: number };
};
export function repeatedCardChecks(page: Page): Promise<RepeatedCardResult>;
export type HeadingSpaceResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { headings: number };
};
export function headingSpaceChecks(page: Page): Promise<HeadingSpaceResult>;
export type LoosePartsResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { containers: number };
};
export function looseBetweenCardsChecks(page: Page): Promise<LoosePartsResult>;
export type NoticeStackResult = {
  out: { severity: string; checkName: string; detail: string }[];
  metrics: { boxes: number };
};
export function noticeStackChecks(page: Page): Promise<NoticeStackResult>;
export function screenChecks(
  page: Page,
  label?: string,
): Promise<{
  viewport: { width: number; height: number };
  problems: string[];
  layout: Awaited<ReturnType<typeof runLayoutChecks>>;
  images: { broken: string[]; noAlt: string[] };
  axe: Awaited<ReturnType<typeof axeChecks>>;
  discovery: DiscoveryResult;
  placement: PlacementResult;
  numberRows: NumberRowResult;
  loneButtons: LoneButtonResult;
  buttonGroups: ButtonGroupResult;
  navRows: NavRowResult;
  repeatedFacts: RepeatedFactResult;
  repeatedCards: RepeatedCardResult;
  headingSpace: HeadingSpaceResult;
  emptyStrip: EmptyStripResult;
  looseParts: LoosePartsResult;
  noticeStack: NoticeStackResult;
  lines: LineResult;
}>;
