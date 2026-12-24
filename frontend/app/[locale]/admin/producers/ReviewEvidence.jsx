// @ts-check
"use client";

/**
 * ReviewEvidence — MEH-1399 chunk 4, the «תיק בדיקה»: the links an admin needs
 * while working a business, gathered next to the checklist instead of hunted
 * for in four tabs. Every value comes from the ProducerAdminOut row the table
 * already has — this component fetches nothing.
 *
 * ## Why the evidence is grouped by KIND and not bound to a checklist item
 *
 * The ticket asks for per-ITEM evidence. That is not implementable safely as
 * the schema now stands, and the reason is worth stating rather than working
 * around quietly.
 *
 * Since chunk 1, checklist items are DB rows whose label is EDITABLE and whose
 * order is admin-controlled. Binding evidence to an item therefore needs a
 * stable key, and the only candidates without a schema change are the label
 * text or the position — both of which the admin is explicitly able to change.
 * Keying behaviour off a display string is the exact defect the categories
 * migration on staging just removed (a chip that vanished when a name was
 * edited), and keying off position breaks the moment someone reorders.
 *
 * So the dossier renders as its own labelled block inside the same expanded
 * sub-row: still inline with the checklist, still one glance, but it survives
 * an admin renaming or reordering every item. Making it truly per-item wants a
 * nullable `evidence_key` column on `admin_checklist_items` — a schema change,
 * and therefore its own revision and its own review gate.
 *
 * Links are `target="_blank" rel="noopener noreferrer"`; Phosphor icons only;
 * logical properties only (`ms-`/`me-`), never `ml-`/`mr-`.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useBadgeCodeLabel } from "@/lib/use-badge-code-label";
import {
  ArrowSquareOut,
  IdentificationCard,
  Image as ImageIcon,
  MagnifyingGlass,
  SealCheck,
} from "@phosphor-icons/react";
import { HEALTH_MINISTRY_FOOD_REGISTRY_URL } from "@/lib/official-registries";
import { instagramUrl } from "@/lib/social-links";
import { copyText } from "@/lib/clipboard";
import ExternalLink from "@/components/ui/ExternalLink";
import Pressable from "@/components/ui/Pressable";
import CopyLabel from "@/components/ui/CopyLabel";

const ICON = 14;
const SECTION_ICON = 16;
// Enough thumbnails to judge a gallery without turning the row into a contact
// sheet; the rest are one click away on the business page.
const MAX_THUMBS = 4;

/**
 * MEH-2174: the stored `website` is rendered as an `href` verbatim, so anything
 * that is not http(s) has to be refused rather than linked. This MIRRORS the
 * server rule and does not invent one — `_url_scheme_validator`
 * (backend/app/schemas/schemas.py:285) tests
 * `stripped.lower().startswith(("http://", "https://"))` and 422s otherwise.
 *
 * There is no proven exploit: that validator is wired to `website` on both
 * current write paths, so every row written since it landed already complies.
 * What this covers is rows that predate it, where the column could still hold
 * a `javascript:` value that an admin click would execute on the admin origin.
 *
 * Deliberately NOT unified with ContactCard's `httpUrl`, which COERCES a
 * protocol-less value to `https://`. That is a different rule for a different
 * job (a public tile that should still work for a sloppy row), and folding the
 * two together would silently change what the public page links to.
 */
function isHttpUrl(raw) {
  const v = (raw || "").trim().toLowerCase();
  return v.startsWith("http://") || v.startsWith("https://");
}

function EvidenceLink({ href, children }) {
  return (
    <ExternalLink
      href={href}
      newTab
      className="inline-flex min-h-touch md:min-h-0 items-center gap-1 text-xs text-primary hover:underline"
    >
      <ArrowSquareOut size={ICON} weight="bold" aria-hidden="true" />
      {children}
    </ExternalLink>
  );
}

function Section({ icon: Icon, title, children }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5 text-xs font-medium text-text">
        <Icon size={SECTION_ICON} aria-hidden="true" />
        <span>{title}</span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 ps-5">
        {children}
      </div>
    </div>
  );
}

export default function ReviewEvidence({ producer }) {
  const t = useTranslations("admin.producers.review.evidence");
  const labelOf = useBadgeCodeLabel();
  const [copied, setCopied] = useState(false);

  if (!producer) return null;

  const {
    name,
    city,
    website,
    instagram,
    images,
    producer_license_number: licenseNumber,
    license_expires_at: licenseExpiresAt,
    kashrut_badges: kashrutBadges,
    id,
  } = producer;

  const copyName = async () => {
    // Clipboard can be denied (permissions, insecure origin). Staying silent
    // is right: the name is on screen and selectable, so the admin loses a
    // convenience, not the ability to do the check.
    if (await copyText(name || "")) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  // Quoted name + city — the query an admin would type anyway, minus the typing.
  const googleQuery = `https://www.google.com/search?q=${encodeURIComponent(
    `"${name || ""}" ${city || ""}`.trim(),
  )}`;

  // MEH-2174: both of these were the raw column value. `instagram` is stored as
  // a BARE HANDLE by the server normalizer, so `href="someaccount"` resolved
  // relative to /he/admin/producers and 404'd in a new tab — the link was born
  // broken. `website` is guarded rather than rewritten: an unusable scheme
  // renders as no link at all, which is the honest state.
  const instagramHref = instagramUrl(instagram);
  const websiteHref = isHttpUrl(website) ? website.trim() : null;

  const thumbs = (images || []).slice(0, MAX_THUMBS);
  const badges = kashrutBadges || [];

  // The small-screen cap below is measured, not chosen: at 375 a bare
  // `max-w-xl` (576px) rendered 481px wide with 151px of it off-screen, so
  // «מספר: …» and the expiry could only be read by scrolling the whole admin
  // table sideways. `100vw - 3rem` subtracts the containing td's own `px-6`.
  // max-width has no start/end side, so this is direction-neutral.
  return (
    <div
      data-testid="review-evidence"
      className="mt-3 border-t border-border pt-3 space-y-3 max-w-[calc(100vw-3rem)] sm:max-w-xl"
    >
      <p className="text-xs font-semibold text-text">{t("heading")}</p>

      <Section icon={IdentificationCard} title={t("license")}>
        <EvidenceLink href={HEALTH_MINISTRY_FOOD_REGISTRY_URL}>
          {t("health_registry")}
        </EvidenceLink>
        <Pressable
          type="button"
          onClick={copyName}
          className="inline-flex min-h-touch md:min-h-0 items-center gap-1 text-xs text-primary hover:underline"
        >
          <CopyLabel copied={copied} label={t("copy_name")} copiedLabel={t("copied")} size={ICON} />
        </Pressable>
        <span className="text-xs text-muted">
          {licenseNumber ? t("license_number", { number: licenseNumber }) : t("no_license_number")}
        </span>
        {/* MEH-2072 captured this date; the checklist is where it earns its
            keep — the admin sees the licence's expiry while judging it. */}
        {licenseExpiresAt && (
          <span className="text-xs text-muted">{t("license_expiry", { date: licenseExpiresAt })}</span>
        )}
      </Section>

      <Section icon={MagnifyingGlass} title={t("signals")}>
        {websiteHref && <EvidenceLink href={websiteHref}>{t("website")}</EvidenceLink>}
        {instagramHref && (
          <EvidenceLink href={instagramHref}>{t("instagram")}</EvidenceLink>
        )}
        <EvidenceLink href={googleQuery}>{t("google_search")}</EvidenceLink>
        {!websiteHref && !instagramHref && (
          <span className="text-xs text-muted">{t("no_links")}</span>
        )}
      </Section>

      <Section icon={ImageIcon} title={t("photos")}>
        {thumbs.length === 0 && (
          <span className="text-xs text-muted">{t("no_photos")}</span>
        )}
        {thumbs.map((url) => (
          <ExternalLink
            key={url}
            href={`https://lens.google.com/uploadbyurl?url=${encodeURIComponent(url)}`}
            newTab
            title={t("reverse_search")}
            className="inline-block"
          >
            {/* Plain <img>: these are admin-only thumbnails of arbitrary remote
                URLs, and routing them through next/image would put every
                producer-supplied host into the optimizer's allowlist. */}
            <img
              src={url}
              alt={t("reverse_search_alt")}
              className="h-10 w-10 rounded object-cover border border-border"
            />
          </ExternalLink>
        ))}
      </Section>

      {badges.length > 0 && (
        <Section icon={SealCheck} title={t("kashrut")}>
          {badges.map((code) => (
            <EvidenceLink
              key={code}
              href={`/api/producers/${id}/kashrut-cert/${code}`}
            >
              {t("certificate", { code: labelOf(code) })}
            </EvidenceLink>
          ))}
        </Section>
      )}
    </div>
  );
}
