// @ts-check
"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useAdminList } from "@/lib/use-admin-list";
import { producerCompleteness } from "@/lib/producer-completeness";
import { clampPage } from "@/lib/pagination";
import { exportProducersToCSV } from "@/lib/admin-producers-export";
import { useAdminAction } from "@/lib/use-admin-action";
import { detailToMessage, errorMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { useDecisionFlow } from "./use-reject-flow";
import { alreadyDecided } from "@/lib/already-decided";
import { CHANGES, decisionValue } from "./ProducerDecisionModal";

// Default rows-per-page on the admin producers table (MEH-23 pagination).
const DEFAULT_PER_PAGE = 25;

// MEH-1011 / MEH-2299 / MEH-1943: only exact approval-gate codes or
// exact historical wire-protocol detail sentences identify the gate. These
// legacy strings are not UI copy; the modal's text comes from message keys.
// A phone gate surfaces the backend instruction, not a request-changes chip.
const GATE_CODES = {
  approval_phone_unverified: "phone",
  approval_photo_missing: "photo",
};

export function approveGateReason(detail) {
  if (detail && typeof detail === "object" && !Array.isArray(detail)) {
    const { code } = detail;
    return typeof code === "string" && Object.hasOwn(GATE_CODES, code) ? GATE_CODES[code] : null;
  }
  // The final-period check also excludes a trailing newline (JS $ can
  // match before a final newline). Never infer a gate from a keyword alone.
  if (typeof detail !== "string" || !detail.endsWith(".")) return null;
  if (/^לא ניתן לאשר בית עסק ללא אימות מספר הוואטסאפ\. בקשי מבעלת העסק לאמת את המספר, או אשרי עם דריסה מפורשת\.$/.test(detail)) return "phone";
  if (/^לא ניתן לאשר בית עסק ללא תמונה\. בקשי מבעלת העסק להעלות תמונה אחת לפחות\.$/.test(detail)) return "photo";
  return null;
}

// MEH-2209: the same gate, mapped to the decision modal's completion-group
// preset. The chip TEXT is kept as well (prefilled into the free text).
// A missing licence number is not a gate: such a business is approved without
// the «מאומת» badge (Sapir 17/11/2026).
const GATE_PRESET_KEY = { photo: "missing_image" };

// Sub-hook 1 — data state, list fetch, filter/page state.
function useProducersData() {
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get("status") || "all";

  // MEH-2096: THE priority case. Manual approval of every business is a locked
  // product invariant (docs/CONTEXT.md §2), so a catch that emptied the list
  // rendered "no businesses awaiting approval" when the API was down — real
  // businesses waiting, and nobody able to tell.
  // MEH-3818: whether the first read has answered. Until then the page shows
  // its table skeleton, not an empty table («אין עסקים») that fills a beat
  // later and pushes the toolbar down under the SLA line (0.04 shift, and a
  // false "nothing to approve" for that beat). Later reads keep the rows on
  // screen, so a filter change does not blank the table.
  const [producerSearch, setProducerSearch] = useState("");
  // The search box filters on submit (Enter / the button): the read's key
  // holds the submitted text.
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [producerStatus, setStatusState] = useState(initialStatus);
  const [incompleteOnly, setIncompleteOnly] = useState(false);
  // MEH-2274 (MEH-1494 chunk B): the annual-review queue. Unlike
  // `incompleteOnly`, which filters the already-fetched list client-side, this
  // one is a SERVER filter — `recommended_at IS NULL OR < now()-12mo` is a
  // clause the client cannot evaluate, because `recommended_at` is not on the
  // public list payload at all (it is admin-only, ProducerAdminOut). So it
  // joins `producerStatus` in the read's key below and re-fetches.
  const [reviewDueOnly, setReviewDueState] = useState(false);
  // Page freshness: server filter, like reviewDueOnly.
  const [staleOnly, setStaleState] = useState(false);
  // MEH-23 — client-side pagination on the admin producers table.
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(DEFAULT_PER_PAGE);
  // MEH-53: which producer's story-card panel is open.
  const [storyCardOpenId, setStoryCardOpenId] = useState(null);

  /** @type {Record<string, unknown>} */
  const params = {};
  if (producerStatus && producerStatus !== "all") params.status = producerStatus;
  if (submittedSearch) params.search = submittedSearch;
  // MEH-2274: only sent when ON. Sending `false` would be harmless today
  // (admin.py defaults it to False) but would put a dead parameter on every
  // request, and the backend reads presence-or-absence for the other flags.
  if (reviewDueOnly) params.recommended_review_due = true;
  if (staleOnly) params.freshness_stale = true;
  // MEH-4467: one cached read (lib/use-admin-list.js). keepPreviousData keeps
  // the rows on screen while a filter loads (MEH-3818); a failed read is
  // `loadError`, never an empty list (MEH-2096).
  const list = useAdminList("/admin/producers", { params, keepPreviousData: true });
  const producers = list.rows;
  const setProducers = list.update;
  const loadError = Boolean(list.error);
  // MEH-3818: once the first read has answered (rows or an error), the page
  // never goes back to its skeleton, even when a later filter has no answer
  // yet. Latched during render (React's «storing information from previous
  // renders»), not in an effect.
  const [answered, setAnswered] = useState(false);
  if (!answered && !list.loading) setAnswered(true);
  const firstLoadDone = answered || !list.loading;

  // A server filter reads with the text in the search box, as before.
  /** @param {(value: any) => void} setFilter */
  const filterBy = (setFilter) => (value) => {
    setFilter(value);
    setSubmittedSearch(producerSearch);
  };
  const setProducerStatus = filterBy(setStatusState);
  const setReviewDueOnly = filterBy(setReviewDueState);
  const setStaleOnly = filterBy(setStaleState);

  // Search submit, retry, and the reload after every write.
  const loadAllProducers = () => {
    if (producerSearch !== submittedSearch) setSubmittedSearch(producerSearch);
    else list.reload();
  };

  return {
    producers, setProducers,
    loadError,
    // The rows on screen are from before a filter, a search or a write.
    reading: list.validating,
    firstLoadDone,
    producerSearch, setProducerSearch,
    producerStatus, setProducerStatus,
    incompleteOnly, setIncompleteOnly,
    reviewDueOnly, setReviewDueOnly,
    staleOnly, setStaleOnly,
    page, setPage,
    perPage, setPerPage,
    storyCardOpenId, setStoryCardOpenId,
    loadAllProducers,
  };
}

// Sub-hook 2 — admin action handlers (each calls loadAllProducers after).
// UIS Pattern A (MEH-228): every mutating handler routes through
// `useAdminAction.run` so a rapid double-click can't double-fire and a
// failed request surfaces a toast instead of a silent no-op. `isBusy(key)`
// is threaded out to AdminProducersTable to disable the in-flight button.
function useProducerActions(loadAllProducers, deps) {
  const t = useTranslations("admin");
  // MEH-848: errorMessage() copy now lives under the error.* namespace.
  const tError = useTranslations("error");
  // MEH-2209: `run` is created by the orchestrator and shared, so the decision
  // flow can be constructed BEFORE this hook — the approve-422 handler below
  // needs its `openDecision`, and a hook cannot use a value defined after it.
  const { run, openDecision } = deps;

  // MEH-3026: a missing licence number no longer blocks approve, so the
  // MEH-2299 `allow_without_license` override (and its opts) is gone.
  // MEH-3914: a business with no English address yet (no Instagram, a
  // Hebrew-only name) answers 422 `slug_required` with a suggestion. The
  // admin confirms or edits it in SlugConfirmDialog, which calls this again
  // with `slug`.
  const [slugPrompt, setSlugPrompt] = useState(null); // {producer, suggested} | null
  const quickApprove = (producer, slug) =>
    run(
      `approve:${producer.id}`,
      async () => {
        // `expected_status` (MEH-4467): the server refuses a business another
        // admin already decided on while this list was open.
        await api.post(`/admin/producers/${producer.id}/approve`, undefined, {
          params: { ...(slug ? { slug } : {}), expected_status: producer.status },
        });
        setSlugPrompt(null);
        loadAllProducers();
        showToast.success(t("producers.toast_approved")); // MEH-1446
      },
      // MEH-1011 Chunk 2: the MEH-799 (photo) / MEH-971 (license) approve gates
      // return 422. Instead of a dead-end toast, auto-open request-changes with
      // the gate-matched chip prefilled so the admin can send it in one click.
      (err) => {
        const detail = err?.response?.data?.detail;
        if (alreadyDecided(err)) loadAllProducers();
        if (detail?.code === "slug_required" || detail?.code === "slug_taken") {
          // slug_taken (409): the typed address belongs to another business;
          // the dialog reopens on the free variant the server proposes.
          if (detail.code === "slug_taken") showToast.error(detailToMessage(detail) || errorMessage(err, tError));
          setSlugPrompt({ producer, suggested: detail.suggested || "" });
          return;
        }
        const status = err?.response?.status;
        const addressRefused =
          status === 422 && detail && typeof detail === "object" &&
          !Array.isArray(detail) && !approveGateReason(detail) && detailToMessage(detail);
        // Another refusal ends the address step: the dialog would otherwise
        // stay open over the request-changes modal. A request that failed (no
        // network, a server error, a sign-in that ended) is one to press again,
        // so the address that was typed stays (MEH-4467).
        const pressAgain = !status || status === 401 || status === 429 || status >= 500;
        if (!addressRefused && !pressAgain) setSlugPrompt(null);
        if (addressRefused) {
          // A typed address was refused (slug_not_latin, …): say why, keep the dialog.
          showToast.error(detailToMessage(detail));
          return;
        }
        if (err?.response?.status === 422) {
          const reason = approveGateReason(err.response.data?.detail);
          if (!reason) {
            // A 422 that is neither a known gate nor has text (e.g. {code} with
            // no message): no preset chip exists for it, so a plain toast.
            showToast.error(errorMessage(err, tError));
            return;
          }
          if (reason === "phone") {
            // MEH-2299: the backend detail already says what to do (ask the
            // owner to verify, or override). No preset fits, so no modal.
            showToast.error(detailToMessage(err.response.data.detail) || errorMessage(err, tError));
            return;
          }
          openDecision(producer, {
            preselect: decisionValue(CHANGES, GATE_PRESET_KEY[reason]),
            text: t(`producers.request_changes.chips.${reason}`),
            // Said inside the window: a toast is under it, and on a phone the
            // sheet covers the toast whole (MEH-4467).
            note: t("producers.request_changes.approve_blocked_info"),
          });
        } else {
          showToast.error(errorMessage(err, tError));
        }
      },
    );
  const toggleStatus = ({ id, status }) =>
    run(
      `status:${id}`,
      async () => {
        await api.post(`/admin/producers/${id}/toggle-status`, undefined, { params: { expected_status: status } });
        loadAllProducers();
        showToast.success(t("producers.toast_status_updated")); // MEH-1446
      },
      // MEH-769: a 409 means the producer isn't in a toggleable state
      // (pending / rejected) — surface the message-key copy that steers the
      // admin to the approve/reject flow. Any other error falls back to the
      // central errorMessage toast (MEH-251).
      (err) => {
        const decided = alreadyDecided(err);
        if (decided) loadAllProducers();
        showToast.error(
          err?.response?.status === 409 && !decided
            ? t("producers.toggle.invalid_transition")
            : errorMessage(err, tError),
        );
      },
    );
  // MEH-1027 Chunk B: the native browser confirm was replaced by a modal dialog
  // (page.js renders it — mirrors the content/page.js category-delete dialog,
  // MEH-1023 Ch.B pattern). Signature unchanged so AdminProducersTable's
  // kebab wiring (Chunk A) is untouched; this now only OPENS the dialog.
  const [confirmDelete, setConfirmDelete] = useState(null); // {id, name} | null
  const deleteProducer = (id, name) => setConfirmDelete({ id, name });
  const closeDeleteConfirm = () => setConfirmDelete(null);
  const confirmDeleteProducer = () => {
    if (!confirmDelete) return;
    const { id } = confirmDelete;
    // MEH-747: surface delete failures — the 500 was previously swallowed
    // silently (no catch), so a failed delete looked like a no-op to the admin.
    // Dialog closes only on success; on failure the delete_error toast fires
    // (run's onError) and the dialog stays open for retry/cancel.
    return run(
      `delete:${id}`,
      async () => {
        await api.delete(`/admin/producers/${id}`);
        showToast.success(t("producers.table.deleted_toast"));
        loadAllProducers();
        setConfirmDelete(null);
      },
      t("producers.table.delete_error"),
    );
  };
  return {
    quickApprove, toggleStatus, deleteProducer,
    // MEH-3914: the English-address confirm before approval.
    slugPrompt, closeSlugPrompt: () => setSlugPrompt(null),
    // MEH-1027 Chunk B: delete confirm dialog controller.
    confirmDelete, closeDeleteConfirm, confirmDeleteProducer,
  };
}

// Outer orchestrator — composes the sub-hooks and computes
// completeness / pagination derivatives. The return object is the
// only surface page.js consumes.
export function useAdminProducers() {
  const data = useProducersData();
  // MEH-226/MEH-2209: ONE busy registry for every admin action on a row — a
  // second useAdminAction instance would let a decision fire while another
  // action on the same row is still in flight. Hoisted here (was inside
  // useProducerActions) so both hooks below share it and the decision flow can
  // be built first; the approve-422 handler needs its opener.
  const { run, isBusy } = useAdminAction();
  const decision = useDecisionFlow(data.loadAllProducers, run);
  const actions = useProducerActions(data.loadAllProducers, {
    run, openDecision: decision.openDecision,
  });

  const exportExcel = () => exportProducersToCSV(data.producers);

  const handleStoryCardUpload = (id, url) =>
    data.setProducers((prev) => prev.map((p) => (p.id === id ? { ...p, story_card_url: url } : p)));

  // MEH-2582: keep the row in step after the approval row links Google, so a
  // collapse + reopen of the checklist does not show "not linked" again.
  const handleGooglePlaceLinked = (id, placeId) =>
    data.setProducers((prev) => prev.map((p) => (p.id === id ? { ...p, google_place_id: placeId } : p)));

  const handlePerPageChange = (n) => {
    data.setPerPage(n);
    data.setPage(1);
  };

  // MEH-1421 (MEH-1388 chunk 4a): read-only dedup signal. Flag a producer that
  // shares a (normalized) name OR city with ANOTHER producer so the admin can
  // eyeball likely-duplicate registrations at approval time (epic "עסק קיים
  // באותו שם/עיר"; MEH-409 dedup). Signal only — no mutation, no auto-block. The
  // badge's title states which axis collided so a shared-city match (weaker than
  // a shared-name match on a growing dataset) reads as context, not a verdict.
  const _norm = (s) => (s || "").trim().toLowerCase();
  const nameCounts = {};
  const cityCounts = {};
  for (const p of data.producers) {
    const n = _norm(p.name);
    const c = _norm(p.city);
    if (n) nameCounts[n] = (nameCounts[n] || 0) + 1;
    if (c) cityCounts[c] = (cityCounts[c] || 0) + 1;
  }

  // Derived: annotate, filter, paginate.
  const annotated = data.producers.map((p) => ({
    ...p,
    _completeness: producerCompleteness(p),
    // MEH-3408: the server compares name and phone against every business in
    // every status (GET /admin/producers dup_name / dup_phone), so a draft's
    // self-registered twin is seen under the «טיוטות» filter too. City stays a
    // loaded-rows comparison: it is the weak axis.
    _dup: {
      name: nameCounts[_norm(p.name)] > 1 || p.dup_name === true,
      city: cityCounts[_norm(p.city)] > 1,
      phone: p.dup_phone === true,
    },
  }));
  const incompleteCount = annotated.filter((p) => p._completeness.priority !== "green").length;
  const visible = data.incompleteOnly
    ? annotated.filter((p) => p._completeness.priority !== "green")
    : annotated;
  // MEH-23 — paginate the filtered list. Re-clamp whenever visible or
  // perPage changes so a filter reducing the list doesn't leave the
  // user stranded on an out-of-range page.
  const totalPages = Math.max(1, Math.ceil(visible.length / data.perPage));
  const safePage = clampPage(data.page, totalPages);
  const pagedVisible = visible.slice((safePage - 1) * data.perPage, safePage * data.perPage);

  return {
    ...data, ...actions, ...decision, isBusy,
    // MEH-2209: the two row entry points keep their names and signatures, so
    // AdminProducersTable's wiring is untouched — only where they land moved.
    // The kebab's "דחייה" opens with nothing chosen; the row's "בקשת השלמה"
    // lands on the completion group without choosing for the admin.
    openReject: decision.openDecision,
    openRequestChanges: (producer) => decision.openDecision(producer, { focus: CHANGES }),
    exportExcel, handleStoryCardUpload, handleGooglePlaceLinked, handlePerPageChange,
    incompleteCount, visible, pagedVisible, safePage, totalPages,
  };
}
