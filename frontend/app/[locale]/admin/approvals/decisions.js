// @ts-check
/**
 * Module:   admin/approvals/decisions
 * Purpose:  What each kind of waiting item can be answered, and the requests
 *           an answer sends. Each kind keeps the route its own queue page uses;
 *           this file is the only place that maps the one screen onto them.
 * Does NOT: hold state or show anything (use-approval-queue.js, ItemScreen.jsx).
 * Related:  backend/app/services/approval_queue.py (builds the items).
 * History:  MEH-2359 (creation).
 */
import api from "@/lib/api";

/** @typedef {import("@/lib/api-responses-approvals").ApprovalItem} ApprovalItem */
/** @typedef {"approve" | "reject" | "note"} Action */
/** What she filled on the item itself. `picked` null = every product. An
 *  undefined date or stamp name = she has not touched it.
 * @typedef {{ expiresOn?: string, supervisor?: string, picked?: string[] | null, slug?: string, reason?: string, note?: string }} Draft */
/** @typedef {{ action: Action, draft: Draft, presetKey?: string, text?: string }} Decision */

export const REASON_MAX = 300; // ProducerNameChangeRequestUpdate, VideoRejectIn
export const NOTE_MAX = 2000;
export const TEXT_MIN = 3; // VideoRejectIn.reason

/** A key that changes when the same thing waits again with something new in
 * it, so a decided item hides only the version she saw. @param {ApprovalItem} item */
export function versionOf(item) {
  if (item.report) return item.report.lines.map((l) => l.id).join();
  if (item.sheet) return item.sheet.map((p) => p.seen).join();
  if (item.category) return item.category.request_ids.join();
  if (item.stamp) return item.stamp.stamp_url;
  if (item.video) return `${item.video.provider}:${item.video.id}`;
  if (item.content || item.new_business) return String(item.waiting_since ?? "");
  return "";
}

/** The products that go up. @param {ApprovalItem} item @param {Draft} draft */
export const productsToPublish = (item, draft) => draft.picked ?? (item.sheet ?? []).map((p) => p.id);

/** @param {ApprovalItem} item @param {Draft} draft */
export const supervisorOf = (item, draft) => draft.supervisor ?? item.stamp?.supervisor ?? "";

/** The answers this item takes that ask her for a reason first: an emailed
 * refusal, or taking a recipe or a workshop off the site.
 * @param {ApprovalItem} item @param {Action} action */
export function asksReason(item, action) {
  if (item.report) return action === "approve" && (item.report.take_down === "recipe" || item.report.take_down === "experience");
  return action === "reject" && item.reason_is_emailed;
}

/** Why «אישור» can't be pressed yet, as a message key, or null.
 * @param {ApprovalItem} item @param {Draft} draft */
export function approveNeeds(item, draft) {
  if (item.new_business?.blocked) return "blocked";
  if (item.certificate && !draft.expiresOn) return "date";
  if (item.stamp && !supervisorOf(item, draft).trim()) return "supervisor";
  if (item.sheet && productsToPublish(item, draft).length === 0) return "picked";
  return null;
}

/** @param {Promise<unknown>} request @param {number[]} statuses answers that mean «already so» */
const orAlready = (request, statuses) =>
  request.catch((err) => {
    if (!statuses.includes(err?.response?.status)) throw err;
  });

/** @param {ApprovalItem} item @param {Decision} decision */
async function reportDecision(item, { action, text }) {
  const about = /** @type {NonNullable<ApprovalItem["report"]>} */ (item.report);
  if (action === "approve" && about.take_down === "business") {
    await api.post(`/admin/producers/${item.business?.id}/toggle-status`, null, { params: { expected_status: "approved" } });
  } else if (action === "approve" && about.take_down) {
    await api.post(`/admin/${about.take_down}s/${about.target_id}/reject`, { feedback: text, expected_status: "approved" });
  }
  // One after the other: a line another admin closed meanwhile is closed.
  for (const line of about.lines) {
    await orAlready(api.post(`/admin/reports/${line.id}/${action === "approve" ? "resolve" : "dismiss"}`), [404, 409]);
  }
}

/** @param {ApprovalItem} item @param {Decision} decision */
async function business(item, { action, draft, presetKey, text }) {
  if (action === "approve") {
    await api.post(`/admin/producers/${item.id}/approve`, null, {
      params: { expected_status: "pending", ...(draft.slug ? { slug: draft.slug } : {}) },
    });
  } else if (action === "note") {
    await api.post(`/admin/producers/${item.id}/request-changes`, { feedback: text });
  } else {
    await api.post(`/admin/producers/${item.id}/reject`, {
      preset_key: presetKey ?? "other",
      expected_status: "pending",
      ...(presetKey ? {} : { reason: text }),
    });
  }
}

/** @param {ApprovalItem} item @param {Decision} decision */
async function content(item, { action, text }) {
  if (action === "approve") {
    const seen = item.content?.updated_at;
    await api.post(`/admin/${item.kind}s/${item.id}/approve`, null, {
      params: { expected_status: "pending", ...(seen ? { seen_updated_at: seen } : {}) },
    });
  } else {
    await api.post(`/admin/${item.kind}s/${item.id}/${action === "note" ? "request-changes" : "reject"}`, { feedback: text, expected_status: "pending" });
  }
}

/** @param {ApprovalItem} item @param {Decision} decision */
async function sheet(item, { action, draft }) {
  const products = item.sheet ?? [];
  const up = action === "approve" ? productsToPublish(item, draft) : [];
  if (up.length > 0) {
    const seen = Object.fromEntries(products.filter((p) => up.includes(p.id)).map((p) => [p.id, p.seen]));
    await api.post(`/admin/producers/${item.id}/product-drafts/approve`, { product_ids: up, seen });
  }
  for (const product of products.filter((p) => !up.includes(p.id))) {
    await orAlready(api.delete(`/admin/producers/${item.id}/product-drafts/${product.id}`), [404]);
  }
}

/** @type {Record<ApprovalItem["kind"], (item: ApprovalItem, decision: Decision) => Promise<unknown>>} */
const SEND = {
  report: reportDecision,
  business,
  sheet,
  recipe: content,
  experience: content,
  name: (item, { action, text }) =>
    api.patch(`/admin/name-change-requests/${item.id}`, action === "approve"
      ? { status: "approved" }
      : { status: "rejected", reason_for_business: text }),
  certificate: (item, { action, draft, text }) =>
    action === "approve"
      ? api.post(`/admin/kashrut/${item.id}/approve`, { expires_on: draft.expiresOn })
      : api.post(`/admin/kashrut/${item.id}/reject`, { notes: text ?? "" }),
  stamp: (item, { action, draft }) =>
    action === "approve"
      ? api.post(`/admin/product-stamps/${item.id}/approve`, {
        supervisor: supervisorOf(item, draft).trim(),
        stamp_url: item.stamp?.stamp_url,
        product_name: item.stamp?.product_name,
      })
      : api.post(`/admin/product-stamps/${item.id}/reject`, { stamp_url: item.stamp?.stamp_url }),
  video: (item, { action, text }) => {
    const seen = { provider: item.video?.provider, id: item.video?.id };
    return api.post(`/admin/producers/${item.id}/video/${action}`, action === "approve" ? seen : { ...seen, reason: text });
  },
  praise: (item, { action }) =>
    api.put(`/admin/producers/${item.business?.id}/testimonials/${item.id}`, { status: action === "approve" ? "approved" : "rejected" }),
  category: async (item, { action }) => {
    for (const id of item.category?.request_ids ?? []) {
      await orAlready(api.patch(`/admin/category-requests/${id}`, { status: action === "approve" ? "approved" : "rejected" }), [404]);
    }
  },
};

/** @param {ApprovalItem} item @param {Decision} decision */
export const sendDecision = (item, decision) => SEND[item.kind](item, decision);
