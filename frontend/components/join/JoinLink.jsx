// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { trackEvent } from "@/lib/analytics";
import { useAuth } from "@/lib/auth-context";

/**
 * Module:   join/JoinLink
 * Purpose:  The one plain link to the business sign-up form
 *           (/register/producer). It always says which link was tapped
 *           (`join_cta_clicked`), so the sign-up funnel has no entry it does
 *           not know about (MEH-4467: seven links sent nothing).
 * Does NOT: swap itself for an owner. A button that should become «לוח
 *           הבקרה שלי» is <BusinessCtaLink>, which draws this for a guest.
 * Related:  components/BusinessCtaLink.jsx · components/ClosingCtaBand.jsx ·
 *           __tests__/JoinLinksAreCounted.test.js (no other link to the form).
 *
 * @param {{ href: string, placement?: string, onClick?: (e: import("react").MouseEvent) => void, children: import("react").ReactNode, className?: string } & Record<string, any>} props
 *   placement: a short fixed slug, such as "join-hero".
 */
export default function JoinLink({ href, placement, onClick, children, ...rest }) {
  const { user } = useAuth();
  // An owner or admin is not someone joining.
  const joining = user?.role !== "producer" && user?.role !== "admin";
  return (
    <Link
      href={href}
      onClick={(/** @type {import("react").MouseEvent} */ e) => {
        if (placement && joining) trackEvent("join_cta_clicked", { placement });
        onClick?.(e);
      }}
      {...rest}
    >
      {children}
    </Link>
  );
}
