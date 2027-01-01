// @ts-check
/**
 * Module:   api-responses-approvals
 * Purpose:  The answer of GET /admin/approvals, checked with the generated
 *           schema (frontend.md rule 19).
 * Does NOT: list fields by hand; the server's own schema is the list.
 * Related:  lib/api-responses-admin.js (why each admin area has its own file),
 *           backend/app/schemas/admin_approvals.py.
 * History:  MEH-2359 (creation).
 */
import { ListApprovalsAdminApprovalsGetResponse } from "@/lib/generated/api.zod";

export const ApprovalQueueSchema = ListApprovalsAdminApprovalsGetResponse;

/** @typedef {import("zod/mini").infer<typeof ApprovalQueueSchema>} ApprovalQueue */
/** @typedef {ApprovalQueue["items"][number]} ApprovalItem */
