// @ts-check
"use client";

// MEH-731: locale-stripping usePathname (returns "/map" on /he/map and
// /en/map) so the `=== "/map"` check below fires under next-intl [locale]
// routing — next/navigation's usePathname keeps the locale prefix and the
// footer would wrongly render on /map.
import { usePathname } from "@/i18n/navigation";
import Footer from "@/components/Footer";
import DashboardFooter from "@/components/DashboardFooter";

const SINGLE_TASK = [
  "/login",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/account-deleted",
  "/newsletter",
  "/unsubscribe",
  "/oauth",
  // Opened from a personal link in an e-mail or a message, for one thing.
  // Not /business-gone: middleware rewrites to it, so the browser keeps the
  // shop's address and the two sides would draw different footers.
  "/c",
  "/claim",
  "/delivery-waitlist",
  "/freshness",
  "/holiday-hours",
  "/order-destinations",
  "/owner-invite",
  "/staff-invite",
];

/**
 * MEH-30 #6 — the /map page fills the viewport with the Leaflet map +
 * bottom sheet; the site footer below it would eat vertical space and
 * create a confusing "scroll past the map" area. Hide the footer on
 * /map (and nested /map/* routes) only.
 *
 * MEH-1954 — producer-dashboard routes get the slim DashboardFooter:
 * the consumer footer is 741px of public navigation inside a management
 * tool (44% of the viewport on /producer/dashboard/events at 390×844,
 * measured in the MEH-999 audit). Every other route keeps the full
 * consumer <Footer />.
 */
/** @param {{ year?: number }} props */
export default function FooterSlot({ year }) {
  const pathname = usePathname();
  if (pathname === "/map" || pathname?.startsWith("/map/")) return null;
  if (pathname === "/producer/dashboard" || pathname?.startsWith("/producer/dashboard/")) {
    return <DashboardFooter year={year} />;
  }
  // MEH-2359: /admin is a management tool too — same slim footer, same reason
  // as the producer dashboard above (the consumer footer is public navigation
  // + newsletter signup under an approvals queue).
  if (pathname === "/admin" || pathname?.startsWith("/admin/")) {
    return <DashboardFooter year={year} />;
  }
  // Sign-in, unsubscribe and e-mailed-link pages do one thing: the full footer
  // (with its newsletter sign-up) was more than half of them on a phone.
  if (SINGLE_TASK.some((path) => pathname === path || pathname?.startsWith(`${path}/`))) {
    // These are public pages on the way in: they keep the language switch, and
    // the reserve under the floating nav goes inside the green.
    return <DashboardFooter year={year} publicPage />;
  }
  return <Footer year={year} />;
}
