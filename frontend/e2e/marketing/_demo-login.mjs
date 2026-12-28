/**
 * Module:   _demo-login
 * Purpose:  Signs a browser context in as the demo owner of staging, through
 *           the site's own login route instead of its form (the form blanks
 *           what is typed before the page is ready).
 * Does NOT: work in a second context by the token alone. The token holds only
 *           with the cookie the same sign-in sets (auth.py, the fingerprint).
 * Related:  site-pictures.mjs, join-screenshots.mjs.
 * History:  MEH-4407 (creation, 24/12/2026).
 */
export const DEMO_OWNER = "demo-owner@example.com";

/** Opens the login page, signs in, and leaves the page there. Returns the token. */
export async function signInDemoOwner(page, base, password) {
  await page.goto(`${base}/login`, { waitUntil: "domcontentloaded" });
  const answer = await page.evaluate(async ([email, pass]) => {
    const r = await fetch("/api/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: pass }) });
    const token = r.ok ? (await r.json()).access_token : "";
    if (token) localStorage.setItem("token", token);
    return { status: r.status, token };
  }, [DEMO_OWNER, password]);
  if (!answer.token) throw new Error(`the demo owner could not sign in (HTTP ${answer.status})`);
  return answer.token;
}
