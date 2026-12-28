// @ts-check
/**
 * Module:   staff
 * Purpose:  The order-staff calls (MEH-3526): the owner lists, invites, says
 *           which orders each one gets, and removes; the invited person accepts.
 * Touches:  GET/POST /producers/me/staff · PATCH/DELETE /producers/me/staff/{id} ·
 *           POST /staff-invites/preview · POST /staff-invites/accept
 *           (backend/app/routers/producer_staff.py).
 * Does NOT: decide who may do what — the server checks every call
 *           (services/order_access.py). Does not hold the token: the invite
 *           page reads it from lib/claim-token.js.
 */

import api from "@/lib/api";
import { StaffInvitePreviewSchema, StaffListOutSchema, StaffMemberOutSchema } from "@/lib/api-responses";

/** @returns {Promise<{ staff: any[], max_staff: number }>} */
export async function listStaff() {
  const res = await api.get("/producers/me/staff");
  return StaffListOutSchema.parse(res.data);
}

/**
 * `scope` (lib/order-scope.js `scopeBody`) left out: an invite sent again keeps its choice.
 * @param {string} email @param {{ orders_scope: string, pickup_location_id?: string }} [scope]
 */
export async function inviteStaff(email, scope) {
  const res = await api.post("/producers/me/staff", { email, ...scope });
  return StaffMemberOutSchema.parse(res.data);
}

/** Which orders this person gets from now on. @param {string} id @param {{ orders_scope: string, pickup_location_id?: string }} scope */
export async function changeStaffOrders(id, scope) {
  const res = await api.patch(`/producers/me/staff/${id}`, scope);
  return StaffMemberOutSchema.parse(res.data);
}

/** @param {string} id */
export async function removeStaff(id) {
  await api.delete(`/producers/me/staff/${id}`);
}

/** @param {string} token */
export async function acceptStaffInvite(token) {
  await api.post("/staff-invites/accept", { token });
}

/**
 * MEH-4137: whose team and which address (masked) the invite went to.
 * Reads only; a dead link answers 404.
 * @param {string} token
 * @returns {Promise<{ business_name: string, invited_email: string }>}
 */
export async function previewStaffInvite(token) {
  const res = await api.post("/staff-invites/preview", { token });
  return StaffInvitePreviewSchema.parse(res.data);
}
