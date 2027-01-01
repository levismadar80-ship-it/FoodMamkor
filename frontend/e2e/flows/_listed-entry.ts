import { expect, request, type Page } from "@playwright/test";
import { EXAMPLE_LINKS, SCANNED } from "../axe-routes";
import type { FormEntry } from "../form-list";
import { GUEST_PAGES, resolvePath, sessionOf } from "./_every-page";
import { postLogin } from "./_list-read";

/**
 * Module:   _listed-entry
 * Purpose:  Who opens a line of ../form-list.ts or ../window-list.ts, and at which address.
 * Related:  97-every-form.spec.ts · ../gallery/every-window.pictures.ts
 * History:  MEH-4467 (moved out of 97-every-form when the windows needed it).
 */

type Listed = Pick<FormEntry, "role" | "as" | "at" | "profile">;

/** Who opens it: nobody, the role's shared account, or an account of its own. */
export async function signedIn({ role, as, profile }: Listed, baseURL: string, headers: Record<string, string>) {
  if (role === "guest") return undefined;
  if (!as) return sessionOf(role);
  const ctx = await request.newContext({ baseURL, extraHTTPHeaders: headers });
  const answer = await postLogin(ctx, { email: as, password: process.env[role === "producer" ? "DEMO_OWNER_PASSWORD" : "DEMO_CONSUMER_PASSWORD"] });
  expect(answer.ok(), `${as} signs in`).toBe(true);
  const { access_token: token } = (await answer.json()) as { access_token: string };
  if (profile) expect((await ctx.patch("/api/users/me", { data: profile, headers: { Authorization: `Bearer ${token}` } })).ok(), `the profile of ${as} is set`).toBe(true);
  const { cookies } = await ctx.storageState();
  await ctx.dispose();
  return { cookies, origins: [{ origin: baseURL, localStorage: [{ name: "token", value: token }] }] };
}

/** The address of its page, from the example links or from a feed. */
export async function addressOf(page: Page, { role, at }: Listed): Promise<string> {
  const listed = (role === "guest" ? GUEST_PAGES : SCANNED[role]).find((p) => p.route === at);
  return EXAMPLE_LINKS[at] ?? (listed ? resolvePath(page, listed) : at);
}
