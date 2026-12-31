/**
 * Module:   _draft-gates
 * Purpose:  What stands between a registered draft and a public shop, asked of
 *           the real backend: an admin can't approve a draft the owner never
 *           sent (MEH-2121), and she can't send one that is not ready.
 * Does NOT: walk past them. Sending asks for a confirmed e-mail, and the link's
 *           token is stored only as a hash, so no browser test can open it; the
 *           way through is in tests/test_meh2100_draft_submit.py (sending) and
 *           tests/test_meh997_e2e_journeys.py (approval).
 * Used by:  19-publish-approve-visible, 22-register-personas (P1).
 */
import { expect, type APIRequestContext } from "@playwright/test";

type Owner = { email: string; password: string };

/**
 * Asks both gates about a new draft.
 * @param hers the context that signs in as the owner and keeps her session
 * @returns her token
 */
export async function expectDraftStaysDraft(
  admin: APIRequestContext,
  hers: APIRequestContext,
  producerId: string,
  owner: Owner,
): Promise<string> {
  const approve = await admin.post(`/api/admin/producers/${producerId}/approve`);
  expect(approve.status(), "a draft the owner never sent can't be approved").toBe(409);
  expect((await approve.json()).detail.code).toBe("admin_business_not_submitted");

  const login = await hers.post("/api/auth/login", { data: owner });
  expect(login.ok(), `the owner signs in (${login.status()})`).toBeTruthy();
  const { access_token: token } = (await login.json()) as { access_token: string };
  const sent = await hers.post("/api/producers/me/submit-for-review", { headers: { Authorization: `Bearer ${token}` } });
  expect(sent.status(), "an unready draft is not sent for review").toBe(422);
  expect((await sent.json()).detail.params.missing).toEqual(expect.arrayContaining(["product", "email_verified"]));
  return token;
}
