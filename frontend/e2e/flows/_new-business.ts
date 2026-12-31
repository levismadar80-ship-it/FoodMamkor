/**
 * Module:   _new-business
 * Purpose:  A business that has just signed up and filled what the review asks
 *           for, with its owner signed in: the start of flows/19 and flows/40.
 * Touches:  the REAL local backend. The owner is a seeded buyer with a
 *           confirmed address who opens a business (the signed-in sign-up), so
 *           no email link is needed; the phone is one of OTP_TEST_NUMBERS.
 * Does NOT: walk the sign-up form (flows/18, 22) or answer for staging: use it
 *           behind LOCAL_BACKEND.
 * Related:  scripts/e2e/start-local-backend.sh (OTP_TEST_*) ·
 *           backend/scripts/seed_persona_demos.py (the buyers) ·
 *           backend/app/services/submission_gate.py (what the review asks for)
 */
import type { APIRequestContext, Browser, BrowserContext, Page } from "@playwright/test";
import { expect, test } from "./_cloudinary-stub";
import { deviceOf, signedInContext, tokenOf } from "./_delivery-days-shared";

// Tel Aviv: a real spot, so the business passes the map's distance filter.
export const LAT = 32.0853;
export const LNG = 34.7818;
const IMAGE = "https://res.cloudinary.com/demo/image/upload/sample.jpg";
const OTP_CODE = "246810";

export interface BusinessRow {
  id: string;
  name: string;
  status: string;
  slug: string | null;
  rejection_reason_code: string | null;
  resubmission_count: number;
}

export interface NewBusiness {
  id: string;
  owner: BrowserContext;
}

/** The row the admin sees in one status of the queue, or undefined. */
export async function inQueue(admin: APIRequestContext, status: string, id: string): Promise<BusinessRow | undefined> {
  const res = await admin.get(`/api/admin/producers?status=${status}`);
  expect(res.ok(), `admin list ${status} (${res.status()})`).toBeTruthy();
  return ((await res.json()) as BusinessRow[]).find((row) => row.id === id);
}

/** Delete the business; its owner becomes a buyer again, ready for the next run. */
export async function closeBusiness(admin: APIRequestContext, business: NewBusiness | null): Promise<void> {
  if (!business) return;
  await business.owner.close();
  const res = await admin.delete(`/api/admin/producers/${business.id}`);
  expect(res.ok(), `deleting the test business (${res.status()})`).toBeTruthy();
}

/** The owner presses «send for review» on the dashboard, and the server takes it. */
export async function sendForReview(page: Page): Promise<void> {
  await page.goto("/producer/dashboard");
  const cta = page.getByTestId("draft-submit-cta");
  await expect(cta).toBeEnabled({ timeout: 20_000 });
  const answer = page.waitForResponse((r) => r.url().includes("/producers/me/submit-for-review"));
  await cta.click(); // one tap, no «are you sure» (MEH-3659)
  expect((await answer).status(), "submit-for-review").toBe(200);
  await expect(page.getByTestId("draft-submit-actions")).toHaveCount(0, { timeout: 15_000 });
}

/** `account` and `phone` belong to one spec each: two specs run at the same time. */
export async function openBusiness(
  browser: Browser,
  admin: APIRequestContext,
  { origin, account, phone, name }: { origin: string; account: string; phone: string; name: string },
): Promise<NewBusiness> {
  // A run that died before closeBusiness left this buyer an owner.
  const left = await admin.get("/api/admin/users", { params: { search: account } });
  expect(left.ok(), `admin users (${left.status()})`).toBeTruthy();
  const before = ((await left.json()) as Array<{ email: string; producer_id: string | null }>).find((u) => u.email === account);
  if (before?.producer_id) await admin.delete(`/api/admin/producers/${before.producer_id}`);

  const buyer = await signedInContext(browser, origin, { email: account, password: process.env.DEMO_CONSUMER_PASSWORD || "" });
  let token = await tokenOf(buyer);
  const categories = (await (await admin.get("/api/categories")).json()) as Array<{ id: number }>;
  const send = async (method: "post" | "put", path: string, data?: object) => {
    const res = await buyer.request[method](`${origin}/api${path}`, { headers: { Authorization: `Bearer ${token}` }, data });
    expect(res.ok(), `${method} ${path} (${res.status()}): ${await res.text()}`).toBeTruthy();
    return res.json();
  };

  // Opening a business ends the buyer's session and starts an owner's: a new token and cookie.
  ({ access_token: token } = (await send("post", "/auth/register/producer", {
    producer_name: name,
    short_description: "בית עסק בדיקה אוטומטי",
    city: "תל אביב",
    address: "הרצל 1",
    lat: LAT,
    lng: LNG,
    phone,
    primary_contact_method: "phone",
    category_ids: [categories[0].id],
    producer_license_number: "000000000", // for a category that asks for one
    declaration_accepted: true,
    terms_accepted: true,
  })) as { access_token: string });
  const { id } = (await send("put", "/producers/me", {
    images: [IMAGE],
    description: "לחם מחמצת שנאפה כל בוקר, בכמות קטנה.",
    has_physical_location: true,
    by_arrangement: true,
  })) as { id: string };
  await send("post", "/producers/me/products", { name: "לחם מחמצת", price_min: 30 });
  await send("post", "/producers/me/verify-phone");
  await send("post", "/producers/me/verify-phone/confirm", { code: OTP_CODE });

  const state = await buyer.storageState();
  await buyer.close();
  for (const entry of state.origins[0].localStorage) if (entry.name === "token") entry.value = token;
  return { id, owner: await browser.newContext({ ...deviceOf(test.info()), storageState: state, baseURL: origin }) };
}
