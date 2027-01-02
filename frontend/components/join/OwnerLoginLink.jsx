// @ts-check
/**
 * Module:   OwnerLoginLink
 * Purpose:  The way in for an owner who already has a page, in the /join hero:
 *           the business. address lands there (lib/business-host.js), and
 *           the hero offered only a new sign-up. Returns to the dashboard.
 * Does NOT: decide who is an owner; the dashboard does that.
 * Related:  HostAddCta.jsx (same label key, same link helper),
 *           BusinessCtaLink.jsx (same keep-the-box rule once auth resolves).
 */
"use client";

import { useLocale } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/lib/auth-context";
import { loginLinkFor } from "@/lib/safe-redirect";
import { localePrefix } from "@/i18n/languages";

/**
 * @param {{ children: import("react").ReactNode, onDark?: boolean }} props The label, from the
 *   server page: its namespace (events) is not shipped to the browser on /join.
 */
export default function OwnerLoginLink({ children, onDark = false }) {
  const { user, loading } = useAuth();
  const locale = useLocale();
  const box = `mt-1 flex w-fit min-h-touch items-center justify-center rounded-md px-2 text-sm font-medium text-link ${onDark ? "mx-auto text-background" : "-ms-2 text-primary sm:mx-auto"}`;

  // Signed in: nothing to sign in to. The box stays, so the photo under it
  // does not move when the session is read.
  if (!loading && user) {
    return <span aria-hidden="true" className={`${box} invisible`}>{children}</span>;
  }
  return (
    <Link
      href={loginLinkFor("/producer/dashboard", localePrefix(locale))}
      data-testid="join-owner-login"
      className={`${box} focus-ring`}
    >
      {children}
    </Link>
  );
}
