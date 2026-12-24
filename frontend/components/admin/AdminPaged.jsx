// @ts-check
"use client";

/**
 * Module:   AdminPaged
 * Purpose:  What surrounds a paged admin list: «1–20 מתוך 75» above it and the
 *           page numbers under it. A list that fits one page (0, 1 or up to 20
 *           rows) gets neither, so short lists look as they did.
 *           `AdminPagedList` is the usual form; `AdminPaged` with `usePaged`
 *           is for a screen that shows the count somewhere else (reviews).
 * Does NOT: filter or sort. Pass the whole list: a write that edits the
 *           list must never see only the page on screen.
 * Related:  lib/use-paged.js, components/Pagination.jsx.
 */
import { useRef } from "react";
import { useTranslations } from "next-intl";
import Pagination from "@/components/Pagination";
import { usePaged } from "@/lib/use-paged";

/** @typedef {{ page: number, totalPages: number, total: number, from: number, to: number, goTo: (page: number) => void }} Paging */

/** «1–20 מתוך 75». The range is isolated: in a Hebrew line 1–20 draws as 20–1.
 * @param {{ paging: Paging, of?: string }} props `of` replaces «מתוך 75» */
export function PagedRange({ paging, of }) {
  const t = useTranslations("admin.common");
  return (
    <>
      <bdi dir="ltr">
        {paging.from}–{paging.to}
      </bdi>{" "}
      {of ?? t("range_total", { total: paging.total })}
    </>
  );
}

/** @param {{ paging: Paging, showRange?: boolean, className?: string, children: import("react").ReactNode }} props */
export default function AdminPaged({ paging, showRange = true, className = "", children }) {
  const top = useRef(/** @type {HTMLDivElement | null} */ (null));
  const many = paging.totalPages > 1;
  return (
    <div
      ref={top}
      className="scroll-mt-[calc(var(--chrome-top,82px)_+_var(--admin-strip-h,0px)_+_8px)]"
    >
      {many && showRange && (
        <p className="mb-2 text-sm text-fg-muted" aria-live="polite" data-testid="paged-range">
          <PagedRange paging={paging} />
        </p>
      )}
      <div className={className}>{children}</div>
      {many && (
        <Pagination
          page={paging.page}
          totalPages={paging.totalPages}
          onChange={(next) => {
            paging.goTo(next);
            // To the top of this list, not of the page: it may sit mid-screen.
            top.current?.scrollIntoView?.({ block: "start" });
          }}
        />
      )}
    </div>
  );
}

/**
 * @template T
 * @param {{ rows: T[], resetKey?: string, showRange?: boolean, className?: string, children: (rows: T[]) => import("react").ReactNode }} props
 */
export function AdminPagedList({ rows, resetKey, showRange, className, children }) {
  const paging = usePaged(rows, resetKey);
  return (
    <AdminPaged paging={paging} showRange={showRange} className={className}>
      {children(paging.rows)}
    </AdminPaged>
  );
}
