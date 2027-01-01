// @ts-check
"use client";

/**
 * Module:   admin/approvals/page
 * Purpose:  «להתחיל»: everything that waits for the admin, one item on the
 *           screen at a time, from the most urgent. `?kind=` starts with one
 *           kind and goes on to the rest.
 * Touches:  GET /admin/approvals; the decisions go out through decisions.js.
 * Does NOT: replace the queue pages (/admin/reports, /admin/kashrut…): they
 *           stay for what is not a decision, such as taking an approved badge down.
 * Related:  backend/app/services/approval_queue.py; ../page.js (the home card).
 * History:  MEH-2359 (creation; Sapir 30/12/2026).
 */
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import AdminLoadError from "@/components/admin/AdminLoadError";
import { SkeletonList } from "@/components/Skeleton";
import Card from "@/components/ui/Card";
import PageTitle from "@/components/ui/PageTitle";
import { buttonLook } from "@/components/ui/button-look";
import ItemScreen from "./ItemScreen";
import { versionOf } from "./decisions";
import { useApprovalQueue } from "./use-approval-queue";
import { useApprovalWords } from "./words";

/** @param {{ tally: { approved: number, rejected: number, returned: number }, done: number }} props */
function TheEnd({ tally, done }) {
  const t = useApprovalWords();
  useEffect(() => document.getElementById("approvals-end-title")?.focus({ preventScroll: true }), []);
  return (
    <div className="space-y-5" data-testid="approvals-end">
      <PageTitle id="approvals-end-title" kind="tool" tabIndex={-1} className="outline-none">{t(done > 0 ? "end_title" : "empty_title")}</PageTitle>
      {done > 0 && (
        <Card as="ul" padding="lg" className="grid grid-cols-3 gap-3">
          {/** @type {const} */ (["approved", "rejected", "returned"]).map((k) => (
            <li key={k}>
              <span className="block font-headline-md text-headline-lg font-bold leading-tight">{tally[k]}</span>{" "}
              <span>{t(`tally.${k}`)}</span>
            </li>
          ))}
        </Card>
      )}
      <Link href="/admin" className={buttonLook("outlined", "md")}>{t("to_home")}</Link>
    </div>
  );
}

/** @param {{ queue: ReturnType<typeof useApprovalQueue> }} props */
function Walk({ queue }) {
  const t = useApprovalWords();
  const { current, left, done } = queue;
  // «First» is the item nobody came to from another: after a skip `done` is still 0.
  const [moved, setMoved] = useState(false);
  // A list that could not be read is never «סיימת».
  if (!current && queue.error) return <AdminLoadError testId="approvals-load-error" onRetry={() => queue.reload()} />;
  if (!current) return <TheEnd tally={queue.tally} done={done} />;
  const total = done + left;
  return (
    <>
      <div data-solid-under-header="" className="sticky top-[var(--chrome-top,82px)] z-10 -mx-[min(1rem,5vw)] mb-5 border-b border-border bg-background px-[min(1rem,5vw)] pb-2.5 pt-1.5">
        <div className="flex items-center justify-between gap-3">
          <Link href="/admin" onClick={() => void queue.flush()} className="tap-area text-primary font-semibold underline decoration-[1.5px] underline-offset-[5px]">
            {t("exit")}
          </Link>
          <span className="text-sm text-fg-muted" data-testid="approvals-left">{t("left", { count: left })}</span>
        </div>
        <div
          role="progressbar" aria-label={t("progress")} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done}
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-border"
        >
          <div className="h-full bg-primary transition-[width] duration-fast motion-reduce:transition-none" style={{ width: `${(done / total) * 100}%` }} />
        </div>
      </div>
      <ItemScreen
        key={`${current.key}@${versionOf(current)}`}
        item={current} draft={queue.draft} setDraft={queue.setDraft}
        first={!moved} last={left === 1} undo={queue.undo}
        decide={(...answer) => { setMoved(true); return queue.decide(...answer); }}
        skip={() => { setMoved(true); queue.skip(); }}
      />
    </>
  );
}

function Approvals() {
  const tc = useTranslations("admin.common");
  const queue = useApprovalQueue(useSearchParams().get("kind"));
  // A box of its own for each: one box that grew from the skeleton into an item
  // counted as a layout shift of the whole screen.
  return queue.loading
    ? <div key="loading" className="max-w-3xl"><SkeletonList count={3} label={tc("loading_f")} /></div>
    : <div key="walk" className="max-w-3xl"><Walk queue={queue} /></div>;
}

export default function AdminApprovalsPage() {
  return <Suspense><Approvals /></Suspense>;
}
