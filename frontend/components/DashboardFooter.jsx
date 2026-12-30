// @ts-check
"use client";

// MEH-2578: locale-aware Link — next/link dropped the /en prefix, and with
// localeDetection off an /en reader landed on the Hebrew page.
import { Link } from "@/i18n/navigation";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";
// MEH-2850: Link elements here carry prefetch={false} — this renders inside
// the site chrome on every page it appears on, and its targets are static, so
// a viewport prefetch would fetch them IN FULL. See Header.jsx.
import Image from "next/image";
import { useTranslations } from "next-intl";
// MEH-2998: the © year is the Israel calendar year, so the server (UTC) and
// every browser agree on it on New Year's night — see lib/established-year.
import { currentIsraelYear } from "@/lib/established-year";
import CookieSettingsButton from "@/components/CookieSettingsButton";
import LanguageToggle from "@/components/LanguageToggle";

/**
 * DashboardFooter (MEH-1954) — slim footer for the producer dashboard.
 *
 * Purpose:  The consumer Footer is 741px tall at 390×844 (44% of the
 *           viewport on /producer/dashboard/events, measured in the MEH-999
 *           audit) and is consumer navigation — «גלו עסקים», newsletter —
 *           inside a management tool. Dashboard routes render this single
 *           row instead: logo, ©, and the utility links only.
 * Does NOT: choose its routes — FooterSlot does. On the public one-task pages
 *           (`publicPage`) it also carries the language switch.
 * Related:  components/FooterSlot.jsx (route conditional),
 *           components/Footer.jsx:250-292 (the copyright bar this mirrors —
 *           same tokens, same 13px/44px link treatment).
 * History:  MEH-1954 (creation); MEH-4112 (data-after-page: hidden while a
 *           dashboard loader is on screen, globals.css).
 */
/** @param {{ year?: number, publicPage?: boolean }} props */
export default function DashboardFooter({ year, publicPage = false }) {
  const t = useTranslations();

  return (
    <footer data-testid="dashboard-footer" data-after-page="" data-site-footer={publicPage ? "" : undefined} data-dashboard-footer={publicPage ? undefined : ""} className="bg-primary-dark">
      <div className="max-w-6xl mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-3">
        <p className="inline-flex items-center gap-2 text-xs text-green-100">
          <Image
            src="/logo-on-warm-dark.svg"
            alt=""
            width={20}
            height={20}
            aria-hidden="true"
          />
          © {year ?? currentIsraelYear()} {t("footer.copyright")}
        </p>
        <ul className="flex flex-wrap items-center justify-center gap-4">
          {publicPage && (
            <li>
              <LanguageToggle
                variant="text"
                className="inline-flex items-center justify-center min-h-touch min-w-touch text-sm text-green-100 hover:text-white transition"
              />
            </li>
          )}
          {[
            { href: "/terms", label: t("nav.footer.terms") },
            // MEH-4815: the owner's own terms (licensing, pricing) sit one tap away.
            { href: BUSINESS_TERMS_PATH, label: t("nav.footer.business_terms") },
            { href: "/privacy", label: t("nav.footer.privacy_short") },
            // MEH-867: IL IS 5568 — the accessibility statement must stay
            // reachable from every page's footer. The MEH-1954 card lists five
            // items without it; dropping it here would regress the legal
            // requirement, so it stays (deviation named in the PR body).
            { href: "/accessibility", label: t("nav.footer.accessibility") },
            // MEH-1312: contact link (ADR-024 exception — position). MEH-2832:
            // the target is /contact, the site's one contact form.
            { href: "/contact", label: t("nav.footer.contact") },
          ].map((link) => (
            <li key={link.href}>
              {/* 13px + min-h-touch: the MEH-1103 footer-utility compromise —
                  WCAG 2.5.5 tap target via vertical padding, not layout. */}
              <Link prefetch={false}
                href={link.href}
                className="inline-flex items-center justify-center min-h-touch min-w-touch text-sm text-green-100 hover:text-white transition"
              >
                {link.label}
              </Link>
            </li>
          ))}
          {/* MEH-3196: withdrawing cookie consent from a dashboard too. */}
          <li>
            <CookieSettingsButton
              testId="dashboard-footer-cookie-settings"
              className="inline-flex items-center justify-center min-h-touch min-w-touch text-sm text-green-100 hover:text-white transition"
            />
          </li>
        </ul>
      </div>
      {/* MEH-1954: no sr-only brand name here. Footer.jsx:117 uses one as an
          <h2> anchoring its brand COLUMN; this footer has no columns, and the
          copyright line above already reads «© <year> מהמקור · Mehamakor» — a second
          announcement of the same word is noise to a screen reader, not a
          label. The <footer> landmark needs no name to disambiguate either:
          FooterSlot renders exactly one footer per route. */}
    </footer>
  );
}
