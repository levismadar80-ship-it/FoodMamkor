// @ts-check
"use client";

/**
 * Module:   ImportWay
 * Purpose:  One way to bring in a shop's details or products: a tappable row
 *           with an icon, a title and a line. The sign-up opener and the
 *           dashboard's «ייבוא מוצרים» show the same row, so an owner who
 *           signed up through one recognises it later (MEH-4821).
 * Does NOT: read anything, or know which ways exist (each caller lists its own).
 * Related:  app/[locale]/register/producer/steps/ImportOpener.jsx ·
 *           components/MenuImport.jsx · components/MenuImportScreenshots.jsx ·
 *           components/CatalogSync.jsx.
 * History:  MEH-4821 (taken out of ImportOpener).
 */
import { Link } from "@/i18n/navigation";
import Pressable from "@/components/ui/Pressable";
import { surfaceLook } from "@/components/ui/surface-look";
import { uiNames } from "@/components/ui/UiNames";

const LOOK = `${surfaceLook("white", "row", "green")} block w-full px-4 py-3 hover:border-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-50`;

/**
 * @param {{ icon: import("react").ReactNode, title: string, body?: string, testId: string,
 *   onClick?: () => void, href?: string, disabled?: boolean, expanded?: boolean, controls?: string }} props
 *   expanded, controls: for a row that opens a panel under it.
 */
export default function ImportWay({ icon, title, body, testId, onClick, href, disabled = false, expanded, controls }) {
  const inner = (
    <span className="flex items-center gap-3 text-start">
      <span className={`${surfaceLook("tint", "round", "none")} shrink-0 size-touch text-primary-dark flex items-center justify-center`} aria-hidden="true">{icon}</span>
      <span className="flex flex-col">
        <span className="font-semibold text-text">{title}</span>
        {body && <span className="text-sm text-fg-muted">{uiNames(body)}</span>}
      </span>
    </span>
  );
  if (href) return <Link href={href} onClick={onClick} data-testid={testId} className={LOOK}>{inner}</Link>;
  return (
    <Pressable data-testid={testId} onClick={onClick} disabled={disabled} aria-expanded={expanded} aria-controls={controls} className={LOOK}>
      {inner}
    </Pressable>
  );
}
