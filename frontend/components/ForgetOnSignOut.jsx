// @ts-check
"use client";
/**
 * Module:   ForgetOnSignOut
 * Purpose:  Throw away every page that is still in memory when someone signs
 *           out. A page is kept alive when the visitor leaves it
 *           (cacheComponents, React Activity), with whatever was typed in it:
 *           on a shared device, whoever opened /login after a sign-out found
 *           the last person's email and password filled in (23/12).
 * Does NOT: act when a session merely expires. The same person is still there,
 *           maybe in the middle of a form (see `logout` in lib/auth-context.js).
 * Related:  lib/auth-context.js (`signOutCount`), app/[locale]/layout.js,
 *           .claude/rules/frontend.md «A page is kept alive on Back».
 */
import { Fragment } from "react";
import { useAuth } from "@/lib/auth-context";

/** @param {{ children: import("react").ReactNode }} props */
export default function ForgetOnSignOut({ children }) {
  const { signOutCount } = useAuth();
  // A new key unmounts the old tree, its hidden pages included.
  return <Fragment key={signOutCount}>{children}</Fragment>;
}
