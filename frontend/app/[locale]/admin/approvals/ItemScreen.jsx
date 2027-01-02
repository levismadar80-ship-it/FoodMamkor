// @ts-check
"use client";

/**
 * Module:   admin/approvals/ItemScreen
 * Purpose:  One waiting item on the screen: what it is, why it reached her, what
 *           to read, and the four answers (keys 1 to 4, Ctrl+Z for «ביטול»).
 * Does NOT: hold the walk (use-approval-queue.js) or the routes (decisions.js).
 *           Mounted anew for each item (`key` in page.js), so a press meant
 *           for the last item never lands on this one.
 * Related:  ItemBody.jsx, DecisionDialogs.jsx, ../producers/SlugConfirmDialog.jsx.
 * History:  MEH-2359 (creation; Sapir 30/12/2026 «כן, לבנות ככה»).
 */
import { useEffect, useRef, useState } from "react";
import { useLocale } from "next-intl";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import { uiNames } from "@/components/ui/UiNames";
import PageTitle from "@/components/ui/PageTitle";
import { formatDate } from "@/lib/format-date";
import { showToast } from "@/lib/toast";
import { useNow } from "@/lib/use-israel-today";
import SlugConfirmDialog from "../producers/SlugConfirmDialog";
import { NoteDialog, ReasonDialog } from "./DecisionDialogs";
import ItemBody from "./ItemBody";
import { approveNeeds, asksReason, productsToPublish } from "./decisions";
import { titleOf } from "./use-approval-queue";
import { useApprovalWords } from "./words";

/** @typedef {import("./decisions").ApprovalItem} ApprovalItem */
/** @typedef {import("./decisions").Draft} Draft */

const HOUR_MS = 3_600_000;
// A second press that was meant for the item before.
const SETTLE_MS = 400;
const KEYS = /** @type {const} */ ({ Digit1: "approve", Digit2: "reject", Digit3: "note", Digit4: "skip", Numpad1: "approve", Numpad2: "reject", Numpad3: "note", Numpad4: "skip" });
const TYPING = 'textarea, select, [contenteditable="true"], input:not([type="checkbox"]), [role="dialog"]';

/** The words on the first two buttons; a kind that is not named uses the default.
 * @param {ApprovalItem} item */
function labelKeys(item) {
  if (item.kind === "sheet") return { approve: "approve_picked", reject: "reject_all" };
  if (item.kind !== "report") return { approve: "approve", reject: "reject" };
  const { take_down: takeDown } = /** @type {NonNullable<ApprovalItem["report"]>} */ (item.report);
  return { approve: takeDown ? `take_down_${takeDown}` : "handled", reject: "no_problem" };
}

/** «מחכה יומיים». @param {{ since: string }} props */
function Waiting({ since }) {
  const t = useApprovalWords();
  const hours = Math.floor((useNow().getTime() - Date.parse(since)) / HOUR_MS);
  if (hours < 1) return t("waiting_now");
  return hours < 24 ? t("waiting_hours", { count: hours }) : t("waiting_days", { count: Math.floor(hours / 24) });
}

/** What was already decided about this business. @param {{ item: ApprovalItem }} props */
function History({ item }) {
  const t = useApprovalWords();
  const locale = useLocale();
  const past = item.history;
  if (!past) return null;
  const { approved = 0, rejected = 0 } = past;
  const words = [];
  if (past.registered_at) words.push(t("history.since", { date: formatDate(past.registered_at, locale) }));
  // A sheet and a new business keep no count of earlier answers.
  if (item.kind !== "sheet" && item.kind !== "business" && item.kind !== "video") {
    const of = item.kind === "report" ? "reports" : "requests";
    if (approved + rejected === 0) words.push(t(`history.${of}_first`));
    if (approved > 0) words.push(t(`history.${of}_approved`, { count: approved }));
    if (rejected > 0) words.push(t(`history.${of}_rejected`, { count: rejected }));
  }
  return <p className="text-sm text-fg-muted mt-1" data-testid="approval-history">{words.join(" ")}</p>;
}

/** The number a keyboard presses, on a screen that has one. @param {{ n: number }} props */
const Key = ({ n }) => (
  <kbd aria-hidden="true" className="hidden md:[@media(hover:hover)]:inline-block rounded-sm border border-current px-1.5 text-xs font-semibold opacity-75">{n}</kbd>
);

/** @param {{ item: ApprovalItem, draft: Draft, setDraft: (part: Draft) => void, last: boolean, first: boolean,
 *   decide: ReturnType<typeof import("./use-approval-queue").useApprovalQueue>["decide"], skip: () => void, undo: () => void }} props */
export default function ItemScreen({ item, draft, setDraft, last, first, decide, skip, undo }) {
  const t = useApprovalWords();
  const [asking, setAsking] = useState(/** @type {"reason" | "note" | "slug" | null} */ (null));
  const wrap = useRef(/** @type {HTMLDivElement | null} */ (null));
  const bar = useRef(/** @type {HTMLDivElement | null} */ (null));
  const shownAt = useRef(0);
  const opening = useRef(first);
  const needs = approveNeeds(item, draft);
  const labels = labelKeys(item);
  const name = titleOf(item, t);

  useEffect(() => {
    shownAt.current = performance.now();
    if (!opening.current) window.scrollTo(0, 0);
    document.getElementById("approval-title")?.focus({ preventScroll: true });
  }, []);

  // The toast with «ביטול» sits above the buttons, never on them.
  useEffect(() => {
    const el = bar.current;
    const root = document.documentElement;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const seen = new ResizeObserver(() => root.style.setProperty("--action-bar-h", `${el.offsetHeight}px`));
    seen.observe(el);
    return () => {
      seen.disconnect();
      root.style.removeProperty("--action-bar-h");
    };
  }, []);

  const saidYes = () => (item.kind === "report" ? t(`done.${labels.approve}`) : t(`done.${item.kind}`, { count: productsToPublish(item, draft).length }));

  const act = {
    approve() {
      if (needs) return;
      if (asksReason(item, "approve")) setAsking("reason");
      else if (item.new_business?.suggested_slug && !draft.slug) setAsking("slug");
      else decide({ action: "approve", draft }, saidYes());
    },
    reject() {
      if (asksReason(item, "reject")) setAsking("reason");
      else decide({ action: "reject", draft }, item.kind === "report" ? t("done.no_problem") : t("done.rejected"));
    },
    note() {
      if (item.can_note) setAsking("note");
    },
    skip() {
      if (last) return;
      skip();
      showToast.info(t("skipped"));
    },
  };

  /** @param {keyof typeof act} answer */
  const press = (answer) => {
    // Nothing was answered before the first item, so no press can be meant for it.
    if (opening.current || performance.now() - shownAt.current >= SETTLE_MS) act[answer]();
  };

  const keys = useRef((/** @type {KeyboardEvent} */ _e) => {});
  useEffect(() => {
    keys.current = (e) => {
      const at = /** @type {HTMLElement} */ (e.target);
      if (asking || e.repeat || at?.closest?.(TYPING)) return;
      if (e.code === "KeyZ" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        undo();
        return;
      }
      // One character acts only while the focus is in the item (WCAG 2.1.4).
      const answer = KEYS[/** @type {keyof typeof KEYS} */ (e.code)];
      if (!answer || e.ctrlKey || e.metaKey || e.altKey || !wrap.current?.contains(at)) return;
      e.preventDefault();
      press(answer);
    };
  });
  useEffect(() => {
    const onKey = (/** @type {KeyboardEvent} */ e) => keys.current(e);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  /** @param {{ presetKey?: string, text: string }} reason */
  const onReason = ({ presetKey, text }) => {
    setAsking(null);
    const down = item.kind === "report";
    decide(
      { action: down ? "approve" : "reject", draft, presetKey, text },
      down ? saidYes() : t("done.rejected_because", { reason: text }),
    );
  };

  const kind = item.report ? t("reports_same", { count: item.report.lines.length }) : t(`kind.${item.kind}`);
  return (
    <>
      {/* As tall as the screen, so the buttons keep one place from item to item. */}
      <div ref={wrap} tabIndex={-1} className="flex min-h-[calc(100dvh-var(--chrome-top,82px)-5rem)] flex-col outline-none" data-testid="approval-item" data-kind={item.kind}>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 mb-2.5">
          <span className={`rounded-full px-3 py-0.5 text-sm font-semibold ${item.urgent ? "bg-danger-100 text-danger-900" : "bg-green-50 text-primary-dark"}`}>
            {kind}
          </span>
          {item.waiting_since && <span className="text-sm text-fg-muted"><Waiting since={item.waiting_since} /></span>}
        </div>
        <PageTitle id="approval-title" kind="tool" tabIndex={-1} className="outline-none own-direction">{name}</PageTitle>
        <History item={item} />
        <div className={`${surfaceLook("warning", "row")} my-4 px-3.5 py-3`} data-testid="approval-why">
          <p className="text-sm font-semibold">{t("why_heading")}</p>
          <p className="[overflow-wrap:anywhere]">
            {uiNames(t(`why.${item.why}`, { count: item.sheet?.length ?? 0, note: item.content?.ai_note ?? "" }))}
          </p>
        </div>
        <div className="pb-6"><ItemBody item={item} draft={draft} setDraft={setDraft} /></div>
        <div
          ref={bar}
          className="sticky bottom-[var(--cookie-banner-h,0px)] z-10 -mx-[min(1rem,5vw)] mt-auto border-t border-border bg-background px-[min(1rem,5vw)] pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {/* Beside the button it keeps closed: the field itself may be below the screen. */}
          {needs && needs !== "blocked" && (
            <p className="mb-2 text-sm" id="approval-needs" data-testid="approval-needs">{t(`needs.${needs}`)}</p>
          )}
          {/* Two in a row on a phone, one in a row once the text is enlarged or a label needs the width (MEH-4467). */}
          <div className="flex flex-wrap gap-2.5 *:min-w-fit *:max-w-full *:flex-[1_1_8rem] md:grid md:grid-cols-[1fr_1fr_auto_auto]">
            <Button
              onClick={() => press("approve")} disabled={Boolean(needs)} trailingIcon={<Key n={1} />}
              aria-describedby={needs && needs !== "blocked" ? "approval-needs" : undefined} data-testid="approval-approve"
            >
              {t(labels.approve)}
            </Button>
            <Button variant="outlined" onClick={() => press("reject")} trailingIcon={<Key n={2} />} data-testid="approval-reject">
              {t(labels.reject)}
            </Button>
            {item.can_note && (
              <Button variant="text" onClick={() => press("note")} trailingIcon={<Key n={3} />} data-testid="approval-note">{t("note")}</Button>
            )}
            <Button
              variant="text" onClick={() => press("skip")} disabled={last} trailingIcon={<Key n={4} />} data-testid="approval-skip"
              className={item.can_note ? "" : "!basis-full md:col-span-2"}
            >
              {t("skip")}
            </Button>
          </div>
        </div>
      </div>
      {asking === "reason" && (
        <ReasonDialog item={item} value={draft.reason ?? ""} onChange={(reason) => setDraft({ reason })} onClose={() => setAsking(null)} onReason={onReason} />
      )}
      {asking === "note" && (
        <NoteDialog
          name={name} value={draft.note ?? ""} onChange={(note) => setDraft({ note })} onClose={() => setAsking(null)}
          onNote={(text) => {
            setAsking(null);
            decide({ action: "note", draft, text }, t("done.note"));
          }}
        />
      )}
      {asking === "slug" && (
        <SlugConfirmDialog
          slugPrompt={{ producer: { id: item.id, name }, suggested: item.new_business?.suggested_slug ?? "" }}
          busy={false}
          onConfirm={(/** @type {string} */ slug) => {
            setAsking(null);
            decide({ action: "approve", draft: { ...draft, slug } }, saidYes());
          }}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
  );
}
