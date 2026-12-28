// @ts-check
"use client";

import { useState } from "react";
import Dialog from "@/components/ui/Dialog";
import { useTranslations, useFormatter } from "next-intl";
import { Certificate, StarOfDavid, X } from "@phosphor-icons/react";
import { parseNaiveUtc } from "@/lib/dates";
import { useNow } from "@/lib/use-israel-today";
import { Link } from "@/i18n/navigation";
import Pressable from "@/components/ui/Pressable";
import { SupervisedBy } from "@/components/KashrutSupervision";
import IconButton from "@/components/ui/IconButton";
import { linkLook } from "@/components/ui/link-look";

// Display-only metadata = none. Labels + tooltips resolve via
// t(`kashrut.badges.${key}.label`/`tooltip`). The `code` axis is the
// API contract from the backend. MEH-4352 removed `artisan-dairy` and MEH-4159
// `organic-kosher`; a stored unknown code is skipped by the filters below,
// never rendered.
export const CODE_TO_KEY = {
  rabanut: "rabanut",
  badatz: "badatz",
  chalak: "chalak",
  mehadrin: "mehadrin",
  shmitta: "shmitta",
  kilayim: "kilayim",
};

function daysUntil(dateStr, now) {
  const date = dateStr ? parseNaiveUtc(dateStr) : null;
  if (!date) return null;
  const diff = date.getTime() - now.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

/**
 * MEH-1672: the certificate viewer. A minimal in-file modal rather than a
 * reuse of components/Lightbox.jsx — that one is a multi-image gallery viewer
 * (prev/next, swipe, index state) with no slot for a caption, and a
 * certificate is one image whose whole point is the three lines UNDER it:
 * validity, who verified, and where the original hangs. Bending the gallery
 * viewer to carry them would have changed a shared component for a single
 * caller. ESC + backdrop + X all close (WCAG 2.1 §2.1.2); the image is
 * `max-h`-capped so it fits a 375px viewport with native pinch-zoom intact.
 */
function CertModal({ src, expiryText, onClose, t }) {
  const tNav = useTranslations("nav");
  // MEH-3583: a photo the proxy cannot serve (404 when the stored asset is
  // gone, 502 when Cloudinary is down) rendered the browser's broken-image
  // «?» box. Keyed by src so opening another badge's cert retries.
  const [failedSrc, setFailedSrc] = useState(/** @type {string | null} */ (null));
  // MEH-3096: overlay, Tab trap, Escape, scroll lock and focus return come
  // from ui/Dialog. Initial focus is the close button (data-autofocus) — once
  // per open, which is what MEH-2129's mount-only effect protected.
  return (
    <Dialog label={t("cert.dialog_label")} onClose={onClose} testId="kashrut-cert-modal" className="relative">
        <IconButton
          data-autofocus
          type="button"
          onClick={onClose}
          label={t("cert.close")}
          data-testid="kashrut-cert-close"
          className="absolute top-3 end-3 w-11 h-11 rounded-full hover:bg-green-50 flex items-center justify-center text-fg-muted"
        >
          <X size={16} weight="bold" aria-hidden="true" />
        </IconButton>
        {/* raw img: src is our own /kashrut-cert proxy route, not a Cloudinary
            URL — lib/cloudinary.js has nothing to transform, and the host is
            not in next.config.js images.remotePatterns (frozen this ticket). */}
        {/* MEH-3096: Dialog's p-6 panel → mt-9: top-3 + h-11 = 56px, content
            starts at 24px, 32px needed, 36px given (the same 4px slack).
            MEH-2038: the top margin is STILL REQUIRED and had to grow 6→11. The
            image is w-full, so moving the close button to end-3 does not clear
            it horizontally — only vertical separation works. Button: top-3
            (12px) + h-11 (44px) = 56px from the card top; the p-4 content box
            starts at 16px, so 40px (mt-10) is the EXACT clearance and mt-11
            (44px) buys a 4px gap. Exact was measured working, but a 0px
            knife-edge overlaps on any sub-pixel rounding or future type change,
            so the margin carries the slack. At the old w-8/mt-6 the numbers
            were 44px vs 40px and the image already tucked 4px under. */}
        {failedSrc === src ? (
          <p data-testid="kashrut-cert-image-unavailable" className="mt-9 text-sm text-fg-muted">
            {t("cert.image_unavailable")}
          </p>
        ) : (
          <img
            src={src}
            alt={t("cert.image_alt")}
            data-testid="kashrut-cert-image"
            onError={() => setFailedSrc(src)}
            className="w-full max-h-[70vh] object-contain rounded mt-9"
          />
        )}
        <div className="mt-3 space-y-1 text-sm">
          {expiryText && <p className="font-medium text-text">{expiryText}</p>}
          <p className="text-fg-muted">{t("cert.verified_by")}</p>
          {/* Over-claim guard (MEH-579): we show the document and say who
              checked it — we never assert the business "is kosher". */}
          <p className="text-fg-muted">{t("cert.original_at_business")}</p>
          {/* MEH-4159: every other badge popover links to its group on
              /about/badges (BadgeRow); the certificate dialog did not. Reuses
              the footer's label, so no new copy. */}
          <Link href="/about/badges#admin-verified" className="tap-area inline-block text-primary underline underline-offset-2">
            {tNav("footer.badges")}
          </Link>
        </div>
    </Dialog>
  );
}

/**
 * @param {object} props
 * @param {"chips"|"quiet"} [props.variant="chips"] - "chips" is the legacy pill
 *   strip (ProfileCompletenessCard); "quiet" (MEH-1334) renders the producer
 *   header's single quiet kosher line: icon + labels joined on one row. Both
 *   variants share the MEH-1260 expiry gate + CODE_TO_KEY contract — one owner.
 * @param {string[]} [props.badges] the producer's kashrut badge codes.
 * @param {string} [props.verified_at]
 * @param {string} [props.expires_at] - MEH-1260 expiry gate.
 * @param {{badge_code: string}[]} [props.certs=[]] - MEH-1672, badges whose approved
 *   certificate the backend will serve. Badge codes only; the URL is built
 *   from producerId + badge_code and points at our proxy, never Cloudinary.
 * @param {string|number} [props.producerId] - required for the cert route; without
 *   it no badge becomes tappable and the strip renders exactly as before.
 * @param {"dairy"|"meat"|"parve"|null} [props.kitchen] - MEH-4379: the business's
 *   «המטבח שלכם» answer, appended to the quiet line («· חלבי»). The backend
 *   already nulls it unless kashrut is verified and current; the strip's own
 *   expiry gate hides it with the badges. Ignored by "chips".
 * @param {import("@/components/KashrutSupervision").Supervision | null} [props.supervision] - MEH-4467:
 *   the named bodies, «בהשגחת …», appended to the quiet line. The bare «בד״ץ» label then says less
 *   than the name, so it stays only when it opens a certificate.
 * @param {string} [props.className] - MEH-2592: the quiet line's own size + colour
 *   classes, replacing the default `text-[12.5px] text-muted` (the header
 *   renders the line as an outlined chip in its tags row). REPLACES rather than
 *   appends: two Tailwind utilities of one property resolve by stylesheet
 *   order, not by class-string order, so appending would not make the
 *   caller's win. Layout classes (flex, wrap, gap) always stay. Ignored by
 *   "chips".
 */
// MEH-4379: the values the API returns for kashrut_dairy.
const KITCHENS = ["dairy", "meat", "parve"];

export default function KashrutBadgeStrip({
  badges,
  verified_at,
  expires_at,
  variant = "chips",
  certs = [],
  producerId = null,
  kitchen = null,
  supervision = null,
  className = "",
}) {
  const t = useTranslations("kashrut");
  const format = useFormatter();
  // MEH-1672: which badge's certificate is open, or null. Declared before the
  // early returns so hook order is stable across every render path.
  const [openCert, setOpenCert] = useState(null);
  const now = useNow(); // MEH-3987: never the clock in a component body
  if (!badges || badges.length === 0) return null;
  // MEH-1260: expired certificate → hide the whole strip, not just flip the
  // near-expiry chip (expiry was previously display-only). Legacy NULL
  // expires_at stays visible — pre-expiry-era rows are still valid.
  // MEH-2518: naive-UTC wire format — parse as UTC, not local time.
  if (expires_at && parseNaiveUtc(expires_at) <= now) return null;

  const expiresInDays = daysUntil(expires_at, now);
  const nearExpiry = expiresInDays !== null && expiresInDays <= 30;

  const expiryText = expires_at
    ? t("expiry.valid_until", {
        date: format.dateTime(parseNaiveUtc(expires_at), { dateStyle: "short" }),
      })
    : null;

  // MEH-1672: a badge is tappable only when the backend listed a servable
  // certificate for it AND we know the producer id to build the route from.
  // Any badge without one keeps today's non-interactive rendering exactly.
  const certCodes = new Set(
    producerId ? (certs || []).map((c) => c?.badge_code).filter(Boolean) : [],
  );
  const certSrc = (code) => `/api/producers/${producerId}/kashrut-cert/${encodeURIComponent(code)}`;

  if (variant === "quiet") {
    const known = badges.filter((code) => CODE_TO_KEY[code]);
    if (known.length === 0) return null;
    const supervised = supervision?.kosher_shown ? supervision : null;
    const named = supervised && known.length > 1;
    const shown = named ? known.filter((code) => code !== "badatz" || certCodes.has(code)) : known;
    const tooltips = shown.map((code) => t(`badges.${CODE_TO_KEY[code]}.tooltip`));
    return (
      // MEH-1672 fix (adversarial review): CertModal renders a <div>, which is
      // invalid inside a <p> (HTML block-in-inline nesting — React's
      // validateDOMNesting warns, and a browser would auto-close the <p>
      // early and reparent siblings). The Fragment keeps the modal a SIBLING
      // of the <p>, not a child, so the line stays a plain <p> exactly as
      // before MEH-1672.
      <>
        <p
          className={`flex flex-wrap items-center gap-x-1.5 ${className || "text-xs text-muted"}`}
          title={[...tooltips, expiryText].filter(Boolean).join(" · ")}
          data-testid="kashrut-quiet-line"
        >
          <StarOfDavid size={14} aria-hidden="true" />
          {/* Same "label · label" row as before. MEH-1672 only changes the
              labels that HAVE a certificate into buttons — the separator, the
              order, and every label without a cert are untouched. */}
          {shown.map((code, i) => {
            const label = t(`badges.${CODE_TO_KEY[code]}.label`);
            return (
              <span key={code} className="flex items-center gap-x-1.5">
                {i > 0 && <span aria-hidden="true">·</span>}
                {certCodes.has(code) ? (
                  <Pressable
                    type="button"
                    onClick={() => setOpenCert(code)}
                    aria-haspopup="dialog"
                    data-testid={`kashrut-cert-trigger-${code}`}
                    className={`${linkLook("inherit")} tap-area inline-flex items-center gap-0.5 transition focus-visible:ring-2 focus-visible:ring-primary rounded`}
                  >
                    {label}
                    {/* MEH-4159: a phone has no hover, so the underline alone
                        did not say «tap to see the certificate» (Sapir 02/12).
                        The icon marks only labels that open one. */}
                    <Certificate size={14} aria-hidden="true" data-testid={`kashrut-cert-icon-${code}`} />
                  </Pressable>
                ) : (
                  label
                )}
              </span>
            );
          })}
          {KITCHENS.includes(kitchen) && (
            <span data-testid="kashrut-kitchen-mark">· {t(`kitchen.${kitchen}`)}</span>
          )}
          {supervised && <SupervisedBy supervision={supervised} />}
          {nearExpiry && <span className="text-accent">· {t("expiry.near_expiry")}</span>}
        </p>
        {openCert && (
          <CertModal
            src={certSrc(openCert)}
            expiryText={expiryText}
            onClose={() => setOpenCert(null)}
            t={t}
          />
        )}
      </>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5 items-center">
      {badges.map((code) => {
        const key = CODE_TO_KEY[code];
        if (!key) return null;
        const label = t(`badges.${key}.label`);
        const tooltipBase = t(`badges.${key}.tooltip`);
        const tooltip = [tooltipBase, expiryText].filter(Boolean).join(" · ");
        const pill =
          "inline-flex items-center rounded-full border border-primary/30 bg-primary/5 text-primary px-2 py-0.5 text-xs font-medium";

        if (certCodes.has(code)) {
          return (
            <Pressable
              key={code}
              type="button"
              title={tooltip}
              onClick={() => setOpenCert(code)}
              aria-haspopup="dialog"
              data-testid={`kashrut-cert-trigger-${code}`}
              className={`${pill} gap-1 hover:bg-primary/10 transition focus-visible:ring-2 focus-visible:ring-primary`}
            >
              {label}
              {/* MEH-4159: same no-hover signifier as the quiet line above. */}
              <Certificate size={12} aria-hidden="true" data-testid={`kashrut-cert-icon-${code}`} />
            </Pressable>
          );
        }

        return (
          <span
            key={code}
            title={tooltip}
            className={`${pill} cursor-default`}
          >
            {label}
          </span>
        );
      })}
      {nearExpiry && (
        <span className="inline-flex items-center rounded-full border border-warning-300 bg-warning-50 text-warning-700 px-2 py-0.5 text-xs font-medium">
          {t("expiry.near_expiry")}
        </span>
      )}

      {/* Exactly one modal: `openCert` holds a single badge code, so two
          certificates can never be open at once. */}
      {openCert && (
        <CertModal
          src={certSrc(openCert)}
          expiryText={expiryText}
          onClose={() => setOpenCert(null)}
          t={t}
        />
      )}
    </div>
  );
}
