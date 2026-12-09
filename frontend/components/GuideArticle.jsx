// @ts-check
/**
 * Module:   GuideArticle
 * Purpose:  Shared shell for MEH-539 onboarding guide pages under
 *           /about/for-businesses/guides/{slug}. Renders a structured
 *           `blocks` array as Hebrew RTL prose with the brand's
 *           Frank-Ruhl-headlines / DM-Sans-body typography pair.
 * Touches:  none. Server-rendered, except a `node` block, which may hold a
 *           client component (MEH-4124: the pricing calculator).
 * Does NOT: own SEO metadata (each page.js exports its own
 *           `metadata`); own routing (App Router handles that); decide
 *           when emails fire (that lives in
 *           backend/app/services/onboarding_followup.py).
 * Related:  frontend/app/[locale]/about/for-businesses/page.js (same
 *           visual tone — header, max-w-3xl container, primary green
 *           CTA), frontend/tailwind.config.js:10-22 (color tokens),
 *           frontend/tailwind.config.js:29-36 (font tokens).
 * History:  MEH-539 (creation, 2026-05-16) — Phase 2D of MEH-615.
 *           1/12/2026 (Refs MEH-4121): `slug` adds the dashboard screenshots +
 *           links (`dashboard` blocks) and «מדריכים נוספים» at the end.
 */
import { getTranslations } from "next-intl/server";
import { BRAND_NAME } from "@/lib/constants";
import SeedMark from "@/components/brand/SeedMark";
import Link from "@/components/ui/Link";
import FeatureTip from "@/components/join/FeatureTip";
import GuideDetails from "@/components/GuideDetails";
import SectionHeading from "@/components/ui/SectionHeading";
import BackLink from "@/components/ui/BackLink";
import GuideCard from "@/components/GuideCard";
import GuideDashboardLink from "@/components/GuideDashboardLink";
import GuideHelpLine, { GuideExternalLink } from "@/components/GuideHelpLine";
import { BUSINESS_GUIDES } from "@/lib/owner-guides";
import { DASHBOARD_PLACES, RELATED_GUIDES, withDashboardLinks } from "@/lib/guide-dashboard-links";
import PageTitle from "@/components/ui/PageTitle";

// MEH-821: brand colors via canonical ADR-019 token classes (text-primary,
// text-primary-dark, text-text, text-accent, bg-background, border-border) —
// was module-scope hex consts + inline style props.

function InlineBold({ text, idBase }) {
  // **bold** segments → <strong>; \n → <br>; everything else passes through.
  const lines = String(text ?? "").split("\n");
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    const rendered = parts.map((part, i) => {
      const key = `${idBase}-${lineIdx}-${i}`;
      if (part.startsWith("**") && part.endsWith("**")) {
        return <strong key={key}>{part.slice(2, -2)}</strong>;
      }
      return <span key={key}>{part}</span>;
    });
    if (lineIdx < lines.length - 1) {
      return (
        <span key={`${idBase}-line-${lineIdx}`}>
          {rendered}
          <br />
        </span>
      );
    }
    return <span key={`${idBase}-line-${lineIdx}`}>{rendered}</span>;
  });
}

// Sapir 9/12/2026: the industry name of an item, small, after it; linked to
// its source (our own file where there is one) when it has an href.
function GuideTerm({ term, newWindow, whatsThis }) {
  return (
    <span className="ms-1 text-sm font-normal text-text/60" data-testid="guide-term">
      (
      {term.href ? (
        <Link href={term.href} target="_blank" rel="noopener noreferrer">
          <bdi>{term.label}</bdi>
          <span className="sr-only"> ({newWindow})</span>
        </Link>
      ) : (
        // bdi: a Latin term inside Hebrew keeps its own order (MEH-3429).
        <bdi>{term.label}</bdi>
      )}
      )
      {term.tip ? <FeatureTip label={whatsThis} text={term.tip} describedBy={undefined} /> : null}
    </span>
  );
}

function renderBlock(block, i) {
  const key = `b-${i}`;
  switch (block.type) {
    case "dashboard":
      // MEH-4121 follow-up: a screenshot of the dashboard place the text just
      // named, linked to it (lib/guide-dashboard-links.js says which, where).
      return (
        <GuideDashboardLink
          key={key}
          place={DASHBOARD_PLACES[block.place]}
          label={block.label}
          testId={`guide-dashboard-${block.place}`}
        />
      );
    case "h2":
      return (
        <SectionHeading
          key={key}
          size="content" className="mt-10 mb-3 sm:mt-12 text-primary"
        >
          {block.text}
        </SectionHeading>
      );
    case "h3":
      return (
        <h3
          key={key}
          className="relative font-headline-md mt-8 mb-2 text-primary-dark text-lg font-bold"
        >
          {block.text}
          {block.term ? <GuideTerm term={block.term} newWindow={block.newWindow} whatsThis={block.whatsThis} /> : null}
        </h3>
      );
    case "p":
      return (
        <p
          key={key}
          className="mb-4 text-base sm:text-lg leading-[1.8] text-text/90"
        >
          <InlineBold text={block.text} idBase={key} />
        </p>
      );
    case "ul":
    case "ol": {
      const Tag = block.type === "ul" ? "ul" : "ol";
      const listClass =
        block.type === "ul"
          ? "list-disc ms-6 mb-4 space-y-2 text-base sm:text-lg leading-[1.8]"
          : "list-decimal ms-6 mb-4 space-y-2 text-base sm:text-lg leading-[1.8]";
      return (
        <Tag key={key} className={`${listClass} text-text/90`}>
          {block.items.map((item, j) => (
            // relative: a term's «?» bubble opens under its own line.
            <li key={`${key}-${j}`} className="relative">
              <InlineBold text={item} idBase={`${key}-${j}`} />
              {block.terms?.[j] ? (
                <GuideTerm term={block.terms[j]} newWindow={block.newWindow} whatsThis={block.whatsThis} />
              ) : null}
            </li>
          ))}
        </Tag>
      );
    }
    // Sapir 9/12/2026: a section closed by default, with a list inside.
    case "details":
      return (
        <GuideDetails
          key={key}
          id={block.id}
          summary={
            <>
              {block.text}
              {block.term ? <GuideTerm term={block.term} newWindow={block.newWindow} whatsThis={block.whatsThis} /> : null}
            </>
          }
        >
          {renderBlock({ ...block.list, newWindow: block.newWindow, whatsThis: block.whatsThis }, `${i}-list`)}
        </GuideDetails>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          className="border-s-4 border-primary ps-4 py-2.5 my-5 text-base sm:text-lg leading-[1.8] italic text-text bg-primary/[0.04]"
        >
          <InlineBold text={block.text} idBase={key} />
        </blockquote>
      );
    case "hr":
      // MEH-2833 (seed layer, board 2): a section break between two parts of
      // a guide is a small centred bloom instead of a hairline — the magazine
      // dinkus. Decoration only (aria-hidden, as the card asks): a screen
      // reader no longer hears a separator. The next part opens with an <h3>
      // in business-story, and with a bold numbered paragraph in the other
      // two guides. `[&+*]:mt-4` sets the next block's top margin to 16px
      // (an <h3> has mt-8 of its own), so the mark sits midway: the prose
      // above ends with mb-4, and py-7 adds 28px on each side.
      return (
        <div key={key} aria-hidden="true" data-testid="seed-dinkus" className="flex justify-center py-7 [&+*]:mt-4">
          <SeedMark size={28} />
        </div>
      );
    case "callout":
      return (
        <p
          key={key}
          className="mb-4 text-base sm:text-lg leading-[1.8] italic text-primary-dark"
        >
          <InlineBold text={block.text} idBase={key} />
        </p>
      );
    case "link":
      return <GuideExternalLink key={key} href={block.href} text={block.text} newWindow={block.newWindow} />;
    case "node":
      // MEH-4124: an interactive piece inside a guide (the pricing
      // calculator), placed by the page's block outline like any other block.
      return <div key={key}>{block.node}</div>;
    default:
      return null;
  }
}

/**
 * The guide body, shared with the stories (MEH-3994): one renderer for the
 * block outline that `lib/guide-blocks.js` builds, so a story and a guide
 * render paragraphs, quotes and section breaks the same way.
 * @param {{ blocks: Array<{ type: string, text?: string, items?: string[] }> }} props
 */
export function GuideBlocks({ blocks }) {
  return <div>{blocks.map(renderBlock)}</div>;
}

export default async function GuideArticle({
  title,
  subtitle,
  readMinutes,
  blocks,
  slug,
  backHref = "/about/for-businesses/guides",
}) {
  // MEH-2772: shell copy lives in messages (guides.article).
  const t = await getTranslations("guides.article");
  // Place names are the dashboard's own titles (full keys), so a root translator.
  const tAll = await getTranslations();
  const shown = withDashboardLinks(blocks, slug).map((b) =>
    "place" in b
      ? { ...b, label: t("dashboard_link", { place: tAll(DASHBOARD_PLACES[b.place].labelKey) }) }
      : { ...b, newWindow: tAll("a11y.new_window"), whatsThis: tAll("whats_this.trigger") },
  );
  const related = (RELATED_GUIDES[slug] ?? [])
    .map((s) => BUSINESS_GUIDES.find((g) => g.slug === s))
    .filter(Boolean);
  return (
    <section className="min-h-svh bg-background text-text">
      <article className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <header className="mb-8 sm:mb-10">
          <p className="text-xs sm:text-sm mb-3 text-accent">
            {t("eyebrow", { minutes: readMinutes })}
          </p>
          <PageTitle kind="page" tone="primary" className="mb-3">
            {title}
          </PageTitle>
          {subtitle ? (
            <p className="italic text-lg sm:text-lg leading-relaxed text-text/90">
              {subtitle}
            </p>
          ) : null}
        </header>

        <GuideBlocks blocks={shown} />

        {related.length > 0 ? (
          <nav aria-labelledby="related-guides-heading" className="mt-14 sm:mt-16" data-testid="related-guides">
            <SectionHeading id="related-guides-heading" size="content" className="mb-4 text-primary">
              {t("related_heading")}
            </SectionHeading>
            <ul className="flex flex-col gap-4">
              {related.map((g) => (
                <li key={g.slug}>
                  <GuideCard
                    guide={g}
                    headingLevel="h3"
                    minutes={tAll("dashboard.producer.guides.minutes", { minutes: g.readMinutes })}
                    title={tAll(`guides.${g.nsKey}.title`)}
                    preview={tAll(`guides.${g.cardKey}`)}
                    cta={tAll("guides.index.cta")}
                  />
                </li>
              ))}
            </ul>
          </nav>
        ) : null}

        <footer className="mt-14 sm:mt-16 border-t border-border pt-8">
          {/* Signed like the emails: «צוות מהמקור» + the logo's seeds, not the founders' names (Sapir 1/12/2026). */}
          <div className="flex items-center gap-3 mb-6" data-testid="guide-signature">
            <SeedMark size={40} />
            <p className="text-base font-headline-md text-text font-semibold">
              {t("team_name", { brand: BRAND_NAME })}
            </p>
          </div>
          {/* MEH-4405: a way to ask the team for help, under every guide. */}
          <GuideHelpLine text={t("help_text")} linkText={t("help_link")} newWindow={tAll("a11y.new_window")} />
          {/* MEH-3060: BackLink — the old rtl:rotate-180 arrow pointed FORWARD in Hebrew. */}
          <BackLink href={backHref} label={t("back")} />
        </footer>
      </article>
    </section>
  );
}
