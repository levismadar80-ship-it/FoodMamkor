// @ts-check
"use client";
/**
 * Module:   EntityHead
 * Purpose:  The top of every page that is about one thing, in the shape of the
 *           business page: on a phone one white card over the photo's last
 *           44px, always in this order: title, one line about it, facts, and
 *           the business behind it. From lg the card's box drops.
 *           `photo` is the address EntityCover was given, `true` when the page
 *           draws its own photo, and null when a message stands between the
 *           photo and the card: a card that rose would cover it.
 * Does NOT: draw the photo (EntityCover) or the page's body.
 * Related:  app/[locale]/producer/[id]/ProducerDetail.jsx (the same card)
 */
import OwnerRow from "@/components/OwnerRow";
import { useCoverPhoto } from "@/components/EntityCover";
import PageTitle from "@/components/ui/PageTitle";
import DotFacts from "@/components/ui/DotFacts";
import KindLine from "@/components/public/KindLine";
import { hebrewLang } from "@/lib/hebrew-lang";

/**
 * @param {{ photo?: string | boolean | null, title: string, lead?: string | null, kind?: { Icon: any, label: string, href?: string, testId?: string } | null,
 *   facts?: import("react").ReactNode[], business?: any, role?: "organizer" | null, testId: string, joined?: boolean, children?: import("react").ReactNode }} props
 */
export default function EntityHead({ photo = null, title, lead = null, kind = null, facts = [], business = null, role = null, testId, joined = false, children = null }) {
  const cover = useCoverPhoto(typeof photo === "string" ? photo : null);
  const hasPhoto = photo === true || Boolean(cover);
  const kindFact = kind && <KindLine key="kind" Icon={kind.Icon} href={kind.href} data-testid={kind.testId}>{kind.label}</KindLine>;
  return (
    <div
      data-testid={`${testId}-head`}
      data-entity-head={hasPhoto ? "over-photo" : ""}
      className={`max-lg:relative max-lg:border max-lg:border-border max-lg:bg-surface max-lg:p-4 ${joined ? "max-lg:rounded-t-xl max-lg:border-b-0" : "max-lg:rounded-xl max-lg:shadow-sm"} [overflow-wrap:anywhere] ${hasPhoto ? "max-lg:-mt-16" : ""}`}
    >
      <PageTitle kind="entity" lang={hebrewLang(title)}>{title}</PageTitle>
      {lead && <p className="mt-2 text-text/85 leading-relaxed whitespace-pre-line" lang={hebrewLang(lead)}>{lead}</p>}
      <DotFacts as="div" className="mt-2 text-sm text-fg-muted" facts={[kindFact, ...facts]} />
      {business?.name && (
        <div className={`lg:max-w-md ${joined ? "mt-2.5" : "mt-3 border-t border-border pt-3 max-lg:-mx-4 max-lg:px-4"}`}>
          <OwnerRow business={business} role={role} testId={`${testId}-business`} />
        </div>
      )}
      {children}
    </div>
  );
}
