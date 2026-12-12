// @ts-check
"use client";

/**
 * Module:   RecommendFormParts
 * Purpose:  The pieces the two /recommend forms share (the community
 *           recommendation and the business's own «הכינו לי עמוד» request):
 *           the page title, the honeypot field and the privacy line under the
 *           submit button. The privacy line is also /contact's.
 * Does NOT: post anything or hold form state; each form owns its own.
 * Related:  RecommendClient.jsx · OwnBusinessRequestClient.jsx ·
 *           app/[locale]/contact/ContactClient.jsx.
 * History:  MEH-4399 — moved out of RecommendClient.jsx when the second form
 *           arrived (rule of two, clone-ratchet).
 */

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import PageTitle from "@/components/ui/PageTitle";

/**
 * MEH-2827 (FinalRecommend): the standard page title — start-aligned, fluid
 * size, the same classes as /about/why-local's h1. The 5xl centred title broke
 * into three lines on a phone.
 *
 * @param {{ children: import("react").ReactNode }} props
 */
export function RecommendTitle({ children }) {
  return (
    <PageTitle kind="page" tone="primary" className="mb-3 text-start">
      {children}
    </PageTitle>
  );
}

/**
 * HONEYPOT. Hidden from sighted users AND from assistive tech (aria-hidden +
 * tabIndex -1), so no human can reach it and any value in it means an
 * automated submitter. The server answers 201 and stores nothing — never a
 * 4xx, which would tell the bot what tripped it. `company` because that is the
 * field name form-filling bots most reliably populate.
 *
 * @param {{ id: string, value: string, onChange: (e: any) => void }} props
 */
export function HoneypotField({ id, value, onChange }) {
  return (
    <div className="hidden" aria-hidden="true">
      <label htmlFor={id}>company</label>
      <input id={id} name="company" type="text" tabIndex={-1} autoComplete="off" value={value} onChange={onChange} />
    </div>
  );
}

/**
 * t.rich, NOT t(): this string carries <link> markup and a plain t() prints
 * the tags on screen. A test whose i18n mock returns a tag-free string cannot
 * see this — which is how it got into RecommendClient the first time round.
 *
 * @param {{ className?: string }} props
 */
export function PrivacyNotice({ className = "mt-4 text-xs text-fg-muted" }) {
  const t = useTranslations("contact");
  return (
    <p className={className}>
      {t.rich("privacy_notice", {
        link: (chunks) => (
          <Link href="/privacy" className="text-primary underline">
            {chunks}
          </Link>
        ),
      })}
    </p>
  );
}
