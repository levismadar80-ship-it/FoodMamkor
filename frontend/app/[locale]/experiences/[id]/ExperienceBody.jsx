// @ts-check
"use client";

/**
 * Module:   ExperienceBody
 * Purpose:  Everything under the title and the sign-up card on a workshop's
 *           page, in the order visitors ask: what it is, what is included,
 *           allergens, what to bring, the map, how to cancel, and what else
 *           this business runs.
 * Touches:  GET /experiences?producer_id= (the business's other workshops).
 * Does NOT: decide who may see the address or the pin (the server does), or
 *           offer the sign-up (components/RegistrationCta.jsx).
 * Related:  ExperienceDetailClient.jsx · components/offer-detail/AllergenSection.jsx ·
 *           app/[locale]/events/[id]/EventDetailClient.jsx (the same «more» list)
 * History:  MEH-4467 (taken out of ExperienceDetailClient.jsx; order and new
 *           parts approved by Sapir 30/12)
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Check } from "@phosphor-icons/react";
import api from "@/lib/api";
import { Link } from "@/i18n/navigation";
import { splitBringList } from "@/lib/bring-list";
import { hebrewLang } from "@/lib/hebrew-lang";
import EventEntryRow, { toEventEntry } from "@/components/EventEntryRow";
import AllergenSection from "@/components/offer-detail/AllergenSection";
// ssr:false inside; the box is reserved in the server HTML (MEH-4452).
import MiniMap from "@/components/MiniMapLazy";
import ReportButton from "@/components/ReportButton"; // MEH-4182
import Card from "@/components/ui/Card";
import SectionHeading from "@/components/ui/SectionHeading";

const MORE_SHOWN = 3;

/** The host's free text as a checklist: one item per line, or per comma. */
function HostTextChecklist({ title, items, headingId, testId }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby={headingId} data-testid={testId}>
      <SectionHeading size="content" id={headingId} className="mb-3">{title}</SectionHeading>
      <ul className="space-y-2">
        {items.map((item, i) => (
          <li key={`${i}-${item}`} className="flex items-start gap-2 text-text/90">
            <Check size={18} weight="bold" className="shrink-0 mt-0.5 text-primary" aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Terms of use 10.6 in short. The confirmation email with the cancel link goes only to who signed up on the site. */
function CancelSection({ onSite, paid }) {
  const t = useTranslations("experiences.detail");
  return (
    <Card as="section" padding="lg" aria-labelledby="experience-cancel-title" data-testid="experience-cancel">
      <SectionHeading size="content" id="experience-cancel-title" className="mb-3">{t("cancel_title")}</SectionHeading>
      <p className="text-base text-text">{t(onSite ? "cancel_on_site" : "cancel_with_host")}</p>
      {paid && (
        <>
          <p className="mt-2 text-sm text-fg-muted" data-testid="experience-cancel-law">{t("cancel_law")}</p>
          <Link href="/terms" className="tap-area mt-2 inline-block text-sm text-primary underline">{t("cancel_terms_link")}</Link>
        </>
      )}
    </Card>
  );
}

/** The business's other upcoming workshops; nothing when there are none or the read failed. */
function MoreFromHost({ ex, producerId, name, today }) {
  const t = useTranslations("experiences.detail");
  const tList = useTranslations("events.list");
  const [found, setFound] = useState(/** @type {{ producerId?: string, list: any[] }} */ ({ list: [] }));
  useEffect(() => {
    let live = true;
    api
      .get("/experiences", { params: { producer_id: producerId } })
      .then((r) => live && setFound({ producerId, list: Array.isArray(r.data) ? r.data : [] }))
      .catch(() => live && setFound({ producerId, list: [] }));
    return () => {
      live = false;
    };
  }, [producerId]);
  const list = (found.producerId === producerId ? found.list : [])
    .filter((/** @type {any} */ other) => String(other.id) !== String(ex.id))
    .slice(0, MORE_SHOWN);
  if (!list.length) return null;
  return (
    <section aria-labelledby="experience-more-heading" data-testid="experience-more">
      <SectionHeading id="experience-more-heading" size="content" className="mb-3">{t("more_from", { name })}</SectionHeading>
      <ul className="border-t border-border">
        {list.map((other) => (
          <li key={other.id}>
            {/* No host on the rows: they are all this business's own. */}
            <EventEntryRow entry={toEventEntry({ ...other, host: null }, "experiences", tList, today)} freeLabel={t("free")} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * @param {{ ex: any, hostBiz: any, today: string, canSignUp: boolean, interest: boolean, paid: boolean }} props
 */
export default function ExperienceBody({ ex, hostBiz, today, canSignUp, interest, paid }) {
  const t = useTranslations("experiences.detail");
  const included = splitBringList(ex.included);
  const bring = splitBringList(ex.requirements);
  // «Not declared, ask before you sign up» only while someone can sign up.
  const showAllergens = ex.allergens?.length > 0 || canSignUp;
  const hasCoords = ex.lat != null && ex.lng != null;
  return (
    <div className="lg:col-start-1 mt-8 space-y-6">
      {ex.description && (
        <div data-testid="experience-description" className="max-w-read text-lg leading-relaxed whitespace-pre-line text-text/90" lang={hebrewLang(ex.description)}>
          {ex.description}
        </div>
      )}

      {(included.length > 0 || showAllergens || bring.length > 0) && (
        <div className="bg-surface border border-border rounded-lg divide-y divide-border [&>section]:p-5" data-testid="experience-details">
          <HostTextChecklist title={t("included_title")} items={included} headingId="experience-included-title" testId="experience-included" />
          {showAllergens && (
            <AllergenSection allergens={ex.allergens} headingId="experience-allergens-title" testId="experience-allergens" beforeSignup />
          )}
          <HostTextChecklist title={t("requirements_title")} items={bring} headingId="experience-bring-title" testId="experience-bring" />
        </div>
      )}

      {/* MEH-1404 / MEH-1417: the server nulls the pin of a home workshop. */}
      {hasCoords && <MiniMap lat={ex.lat} lng={ex.lng} name={ex.title} />}

      {/* A date still to arrange is no booking, so there is nothing to cancel. */}
      {canSignUp && !interest && (
        <CancelSection onSite={(ex.registration_method ?? "site_form") === "site_form"} paid={paid} />
      )}

      {hostBiz && <MoreFromHost ex={ex} producerId={hostBiz.producer_id} name={hostBiz.producer_name} today={today} />}

      {/* MEH-4182: last, small and grey (Airbnb «Report this listing»). */}
      <div><ReportButton kind="experience" itemId={ex.id} /></div>
    </div>
  );
}
