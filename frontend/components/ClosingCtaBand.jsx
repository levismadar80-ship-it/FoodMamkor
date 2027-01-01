// @ts-check
/**
 * Module:   ClosingCtaBand
 * Purpose:  The one full-green band that ends every page closing on a business
 *           call to action: inverted mark, cream heading, a line or three, the
 *           cream join button, an optional meta line and an optional
 *           «שאלה לפני? כתבו לנו». Same look on every page, built once.
 * Does NOT: decide who sees which button — BusinessCtaLink does (guest/consumer
 *           → the page's join label, producer → «לוח הבקרה שלי», admin → none).
 *           Does not own any page's copy: every string except the contact pair
 *           arrives as a prop, so each page keeps its words verbatim.
 *           Does not hide a sticky bar — /join's JoinStickyBar watches the
 *           `data-join-closing` attribute /join passes through `...rest`.
 * Related:  app/[locale]/join/page.js (the original, MEH-2799 SPEC §1.8) ·
 *           app/[locale]/home/HomeStaticBlocks.jsx HomeCTA ·
 *           app/[locale]/about/process/AboutProcessClient.jsx (07 — CTA) ·
 *           app/globals.css `body:has([data-meets-footer])` (MEH-2487: the
 *           footer drops its top margin so the green runs straight into it).
 * History:  MEH-2824 (extracted from /join, markup unchanged there).
 *
 * No "use client": it renders from /join's server page and from client
 * components alike. useTranslations works in both. The root provider ships the
 * two `join` keys it reads (CORE_SUBTREES in lib/client-messages.js, MEH-4519),
 * so they are spelled out in full here.
 */
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import OwnerLoginLink from "@/components/join/OwnerLoginLink";
import { buttonLook } from "@/components/ui/button-look";

const LOGO_MARK_PX = 56;

const CTA_CLASS =
  `${buttonLook("onDark", "lg")} w-full sm:w-auto font-semibold focus-visible:ring-2 focus-visible:ring-gold-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-primary`;

const BODY_CLASS = "text-base leading-relaxed text-background max-w-[46ch] mx-auto";

// «שאלה לפני? כתבו לנו» → /contact. Its own component so the hook only runs
// where the line is shown.
function ContactLine() {
  const tJoin = useTranslations();
  return (
    <p className="mt-4 text-sm text-background">
      {tJoin("join.closing.question")}{" "}
      <Link
        href="/contact"
        className="text-link rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark"
      >
        {tJoin("join.draft.cta")}
      </Link>
    </p>
  );
}

/**
 * @param {object} props
 * @param {string} props.title
 * @param {string | string[]} [props.body]  one line, several (one <p> each), or none
 * @param {string} props.ctaHref
 * @param {string} props.ctaLabel  the guest/consumer label
 * @param {string} [props.meta]  small line under the button
 * @param {boolean} [props.contact]  adds «שאלה לפני? כתבו לנו» → /contact
 * @param {import("react").ReactNode} [props.login]  the line for an owner who already has a page
 * @param {string} [props.ctaTestId]  data-testid on the guest button
 * @param {string} [props.ctaPlacement]  join_cta_clicked placement slug (MEH-4406)
 * @param {string} [props.className]  extra classes on the <section> (e.g. scroll-mt-24)
 * @param {string} [props.id]  lands on the <section> (an in-page anchor target)
 * Any other prop (data-testid, id, data-*) lands on the <section>.
 */
export default function ClosingCtaBand({
  title,
  body,
  ctaHref,
  ctaLabel,
  meta,
  contact = false,
  login,
  ctaTestId,
  ctaPlacement,
  className = "",
  ...rest
}) {
  const lines = [body].flat().filter(Boolean);
  return (
    // `rest` first: a caller can add attributes but cannot drop the footer
    // marker or the band's own classes.
    <section
      {...rest}
      data-meets-footer
      className={`bg-primary text-background py-14 md:py-20 ${className}`.trim()}
    >
      <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center">
        <Image
          src="/logo-inverted.svg"
          alt=""
          aria-hidden="true"
          width={LOGO_MARK_PX}
          height={LOGO_MARK_PX}
          unoptimized
          className="mx-auto mb-5"
        />
        <h2 className="font-headline-lg font-bold text-background text-[clamp(28px,6vw,44px)] leading-tight text-balance">
          {title}
        </h2>
        {lines.map((line, i) => (
          // Static list, may repeat a line — the index is the stable key.
          <p key={i} className={`${i === 0 ? "mt-3.5" : "mt-1.5"} ${BODY_CLASS}`}>
            {line}
          </p>
        ))}
        <div className="mt-7">
          <BusinessCtaLink href={ctaHref} data-testid={ctaTestId} trackPlacement={ctaPlacement} className={CTA_CLASS}>
            {ctaLabel}
          </BusinessCtaLink>
        </div>
        {meta && <p className="mt-3 text-sm text-background">{meta}</p>}
        {contact && <ContactLine />}
        {login && <OwnerLoginLink onDark>{login}</OwnerLoginLink>}
      </div>
    </section>
  );
}
