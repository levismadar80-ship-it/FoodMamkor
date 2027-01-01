// @ts-check
"use client";

/**
 * BadgesExplainer — body of /about/badges (MEH-2701).
 *
 * Generated from BADGE_CONFIG via badgesByEvidence(): one section per evidence
 * group, anchored by the evidence key (#admin-verified, #editorial,
 * #self-declared, #system) — the anchors BadgeRow's hero popovers link to.
 * Each badge shows the same pill the reader tapped plus its locked tooltip
 * copy; this page adds only the group headings and intros. MEH-3667: «מאומת»,
 * «בחירת העורכות» and «מובילת קהילה» carry the full text /about used to show,
 * under the anchors #verification, #editors-pick and #community-leader.
 */
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { badgesByEvidence } from "@/lib/badges";
import { useBadgeCopy } from "@/lib/use-badge-copy";
import { badgeIcon } from "@/lib/chip-icons";
import { COLOR_CLASSES, VerifiedChip } from "@/components/BadgeRow";
import { rescueBagsEnabled } from "@/lib/rescue";
import SectionHeading from "@/components/ui/SectionHeading";
import PageTitle from "@/components/ui/PageTitle";

// Target of the <link> tag inside a group's intro, when it has one. The link
// text lives inside the sentence (t.rich), so no locale is left with a
// dangling lead-in.
const GROUP_LINKS = {
  "admin-verified": "/about/process",
  // MEH-2832: a self-declared badge that looks wrong is a correction.
  "self-declared": "/contact?topic=correction",
};

// Each group is one card (screen review 1/1/2027, "cleaner"): the rows inside
// it with a line between them, the badge at the start and what it says beside
// it, under it on a phone.
const LIST_CLASS = "divide-y divide-border rounded-2xl border border-border bg-surface-card px-4 sm:px-6";
const ITEM_CLASS = "grid gap-x-6 gap-y-1.5 py-4 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-start sm:[&>*:not(:first-child)]:col-start-2";
// The four «בעונה» badges say the same thing for four products: one row.
const SEASON = ["in_season_oil", "in_season_honey", "in_season_fruit", "in_season_veg"];
const ITEM_TEXT_CLASS = "text-base leading-[1.7] text-text/85";

// MEH-3667: the three badges /about used to explain in full cards keep that
// full text here (about.consumer.*, the same words), and the /about anchors
// they had. The other badges show their tooltip line.
const ITEM_ID = { verified: "verification", recommended: "editors-pick" };

function VerifiedBody() {
  // The /about/process link is the group intro's, a few lines above.
  const t = useTranslations("about.consumer.verification");
  return (
    <>
      <p className={ITEM_TEXT_CLASS}>{t("body_1")}</p>
      <p className={ITEM_TEXT_CLASS}>{t("body_2")}</p>
    </>
  );
}

function EditorsPickBody() {
  const t = useTranslations("about.consumer.editors_pick");
  return (
    <>
      <p className={ITEM_TEXT_CLASS}>{t("body_1")}</p>
      <p className={ITEM_TEXT_CLASS}>{t("list_lead")}</p>
      <ul className="grid gap-2 max-w-read">
        {["item_1", "item_2"].map((item) => (
          <li key={item} className={`flex gap-2.5 ${ITEM_TEXT_CLASS}`}>
            <span aria-hidden="true" className="mt-[0.7em] h-1.5 w-1.5 shrink-0 rounded-full bg-current text-accent" />
            <span>{t(item)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

const LONG_BODY = { verified: VerifiedBody, recommended: EditorsPickBody };

/** The «בעונה» badges that can show, in one row with one line. */
function SeasonItem({ badges }) {
  const t = useTranslations("about_badges");
  return (
    <li id="in-season" data-testid="badges-item-in_season" className={`scroll-mt-24 ${ITEM_CLASS}`}>
      <span className="flex flex-wrap gap-1.5">
        {badges.map((badge) => <BadgeFace key={badge.key} badge={badge} icon={badgeIcon(badge.key)} />)}
      </span>
      <p className={ITEM_TEXT_CLASS}>{t("season_body")}</p>
    </li>
  );
}

function BadgeBody({ badge }) {
  const Body = LONG_BODY[badge.key];
  return Body ? <Body /> : <p className={ITEM_TEXT_CLASS}>{badge.tooltip}</p>;
}

// MEH-2827: «מובילת קהילה» is a TrustBadge (reviews-driven), not a
// BADGE_CONFIG entry, so badgesByEvidence() never listed it. It is earned by
// the system, so it opens the «אוטומטי» group, with the tooltip readers see.
function CommunityLeaderItem() {
  const tTrust = useTranslations("trust");
  const t = useTranslations("about.consumer.community_leader");
  return (
    <li id="community-leader" data-testid="badges-item-community_leader" className={`scroll-mt-24 ${ITEM_CLASS}`}>
      {/* TrustBadge's tier-4 face, without its tooltip wrapper (a role-less
          span with aria-label; the text below is the tooltip anyway). Parity
          with the real TrustBadge: AboutTrustCards.test.jsx. */}
      <span
        data-testid="community-chip"
        className="justify-self-start inline-flex items-center rounded-full border font-medium text-compact px-2 py-0.5 bg-warning-50 text-warning-700 border-warning-200"
      >
        {tTrust("tier_4.label")}
      </span>
      {/* MEH-3667: the full /about text replaces the tooltip line. */}
      <p className={ITEM_TEXT_CLASS}>{t("body_1")}</p>
      <p className={ITEM_TEXT_CLASS}>{t("body_2")}</p>
    </li>
  );
}

// The badge face as readers see it. MEH-2827: «מאומת» is the gold seal chip
// from the business page (BadgeRow's VerifiedChip), not the green pill its
// BADGE_CONFIG color would give — that color stays as is for the surfaces
// that use it.
function BadgeFace({ badge, icon }) {
  if (badge.key === "verified") return <VerifiedChip label={badge.label} className="justify-self-start" />;
  return (
    <span
      className={`justify-self-start inline-flex items-center gap-1 px-2.5 text-compact py-0.5 rounded-full font-medium ${COLOR_CLASSES[badge.color] || COLOR_CLASSES.muted}`}
    >
      {icon && <span aria-hidden="true" className="inline-flex">{icon}</span>}
      {badge.label}
    </span>
  );
}

export default function BadgesExplainer() {
  const t = useTranslations("about_badges");
  // MEH-2716: «מצילים מזון» can only light while the rescue pilot is on, so
  // the page does not explain a badge nobody can see.
  const pilotOn = rescueBagsEnabled();
  const withCopy = useBadgeCopy();
  const groups = badgesByEvidence()
    .map((g) => ({
      ...g,
      badges: g.badges.filter((b) => b.key !== "rescue_saving" || pilotOn).map(withCopy),
    }))
    .filter((g) => g.badges.length > 0);

  return (
    <section className="min-h-svh bg-background text-text">
      <article data-testid="badges-explainer" className="read-lines max-w-read-page mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <header className="mb-8 sm:mb-10">
          <PageTitle kind="page" className="mb-5">
            {t("h1")}
          </PageTitle>
          <p className="text-lg sm:text-xl leading-[1.8] text-text/90">{t("intro")}</p>
        </header>

        <nav aria-label={t("jump_label")} className="flex flex-wrap gap-2">
          {groups.map(({ evidence }) => (
            <a key={evidence} href={`#${evidence}`} className="inline-flex min-h-touch items-center rounded-full border border-border bg-surface-card px-4 text-sm font-medium text-text hover:border-primary focus-ring">
              {t(`groups.${evidence}.heading`)}
            </a>
          ))}
        </nav>

        {groups.map(({ evidence, badges: all }) => {
          const href = GROUP_LINKS[evidence];
          const season = all.filter((b) => SEASON.includes(b.key));
          const badges = all.filter((b) => !SEASON.includes(b.key));
          return (
            <section
              key={evidence}
              id={evidence}
              data-testid={`badges-group-${evidence}`}
              className="scroll-mt-24 mt-10 sm:mt-12"
            >
              <SectionHeading size="content" className="mb-2">
                {t(`groups.${evidence}.heading`)}
              </SectionHeading>
              <p className="mb-4 text-base sm:text-lg leading-[1.8] text-text/90">
                {t.rich(`groups.${evidence}.intro`, {
                  link: (chunks) => (
                    <Link href={href} className="text-link text-primary hover:opacity-90 focus-ring rounded-sm">
                      {chunks}
                    </Link>
                  ),
                })}
              </p>
              <ul className={LIST_CLASS}>
                {evidence === "system" && <CommunityLeaderItem />}
                {badges.map((badge) => (
                  <li
                    key={badge.key}
                    id={ITEM_ID[badge.key]}
                    data-testid={`badges-item-${badge.key}`}
                    className={`scroll-mt-24 ${ITEM_CLASS}`}
                  >
                    <BadgeFace badge={badge} icon={badgeIcon(badge.key)} />
                    <BadgeBody badge={badge} />
                  </li>
                ))}
                {season.length > 0 && <SeasonItem badges={season} />}
              </ul>
            </section>
          );
        })}
      </article>
    </section>
  );
}
