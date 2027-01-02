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
import { Fragment } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { BRAND_NAME } from "@/lib/constants";
import { urlForLocalePath } from "@/lib/i18n-seo";
import { buildGuideArticleJsonLd } from "@/lib/guide-article-json-ld";
import { serializeJsonLd } from "@/lib/seo";
import SeedMark from "@/components/brand/SeedMark";
import Link from "@/components/ui/Link";
import Box from "@/components/ui/Box";
import Card from "@/components/ui/Card";
import FeatureTip from "@/components/join/FeatureTip";
import GuideDetails from "@/components/GuideDetails";
import SectionHeading from "@/components/ui/SectionHeading";
import BackLink from "@/components/ui/BackLink";
import SectionAnchorNav from "@/components/SectionAnchorNav";
import { CaretLeft } from "@phosphor-icons/react/ssr";
import { Link as LocaleLink } from "@/i18n/navigation";
import ReadingProgress from "@/components/ReadingProgress";
import RememberGuide from "@/components/RememberGuide";
import AssistantSubject from "@/components/AssistantSubject";
import { guideSubject } from "@/lib/page-subject";
import GuideDashboardLink from "@/components/GuideDashboardLink";
import GuideHelpLine, { GuideExternalLink } from "@/components/GuideHelpLine";
import { BUSINESS_GUIDES, guidePath } from "@/lib/owner-guides";
import { DASHBOARD_PLACES, RELATED_GUIDES, withDashboardLinks } from "@/lib/guide-dashboard-links";
import PageTitle from "@/components/ui/PageTitle";
import Heading from "@/components/ui/Heading";
import { uiNames } from "@/components/ui/UiNames";

// MEH-821: brand colors via canonical ADR-019 token classes (text-primary,
// text-primary-dark, text-text, text-accent, bg-background, border-border) —
// was module-scope hex consts + inline style props.

// Design pass 3 (10/12): «סעיף 3» and «סעיפים 1, 2 ו-4» in a guide's text link
// to those sections when the guide gave its numbered headings anchors
// (`refs`: "3" → id). A single reference links whole; in a list, each number.
// eslint-disable-next-line security/detect-unsafe-regex -- linear: each repeat starts with a separator («, » / « ו-» / « and ») and \d+ cannot match one, so there is no overlap to backtrack over; the input is our own guide text
const SECTION_REF = /((?:סעיפים|סעיף|sections|section) \d+(?:(?:, | ו-|,? and )\d+)*)/i;

function RefLink({ id, children }) {
  return (
    // eslint-disable-next-line design-system/no-html-anchor -- a same-page #fragment jump, like SectionAnchorNav; ui/Link is the locale router's Link
    <a
      href={`#${id}`}
      data-testid={`guide-section-ref-${id}`}
      className="font-semibold text-primary text-link focus-ring"
    >
      {children}
    </a>
  );
}

function WithSectionLinks({ text, refs, idBase }) {
  if (!refs) return uiNames(text);
  return text.split(SECTION_REF).map((piece, i) => {
    const key = `${idBase}-ref-${i}`;
    if (i % 2 === 0) return <Fragment key={key}>{uiNames(piece)}</Fragment>;
    const numbers = piece.match(/\d+/g) ?? [];
    if (numbers.some((n) => !refs[n])) return piece;
    if (numbers.length === 1) return <RefLink key={key} id={refs[numbers[0]]}>{piece}</RefLink>;
    return (
      <span key={key}>
        {piece.split(/(\d+)/).map((bit, j) =>
          /^\d+$/.test(bit) ? <RefLink key={j} id={refs[bit]}>{bit}</RefLink> : bit,
        )}
      </span>
    );
  });
}

function InlineBold({ text, idBase, refs = undefined }) {
  // **bold** segments → <strong>; \n → <br>; everything else passes through.
  const lines = String(text ?? "").split("\n");
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    const rendered = parts.map((part, i) => {
      const key = `${idBase}-${lineIdx}-${i}`;
      if (part.startsWith("**") && part.endsWith("**")) {
        return <strong key={key}>{part.slice(2, -2)}</strong>;
      }
      return (
        <span key={key}>
          <WithSectionLinks text={part} refs={refs} idBase={key} />
        </span>
      );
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
// its source (our own file where there is one) when it has an href. In brackets
// after a text; `alone` on its own line, where brackets would close nothing.
function GuideTerm({ term, newWindow, whatsThis, alone = false }) {
  return (
    <span className="ms-1 text-sm font-normal text-fg-muted" data-testid="guide-term">
      {alone ? null : "("}
      {term.href ? (
        <Link href={term.href} target="_blank" hint={false} rel="noopener noreferrer" className={alone ? "tap-area" : undefined}>
          <bdi>{term.label}</bdi>
          <span className="sr-only"> ({newWindow})</span>
        </Link>
      ) : (
        // bdi: a Latin term inside Hebrew keeps its own order (MEH-3429).
        <bdi>{term.label}</bdi>
      )}
      {alone ? null : ")"}
      {term.tip ? <FeatureTip label={whatsThis} text={term.tip} describedBy={undefined} /> : null}
    </span>
  );
}

// `Sub` is the tag of an "h3" block: h2 while no h2 block came before it, so a
// guide without h2 parts does not jump from the title to a third level.
/** @param {any} block @param {number | string} i @param {"h2" | "h3"} [Sub] */
function renderBlock(block, i, Sub = "h3") {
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
        <Sub
          key={key}
          className="relative font-headline-md mt-8 mb-2 text-text text-lg font-bold"
        >
          {block.text}
          {block.term ? <GuideTerm term={block.term} newWindow={block.newWindow} whatsThis={block.whatsThis} /> : null}
        </Sub>
      );
    case "p":
      return (
        <p
          key={key}
          className="mb-4 text-base sm:text-lg leading-[1.8] text-text/90"
        >
          <InlineBold text={block.text} idBase={key} refs={block.refs} />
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
              <InlineBold text={item} idBase={`${key}-${j}`} refs={block.refs} />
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
          summary={block.text}
        >
          {/* Inside the section, not in its <summary>: a link or a button in a
              summary is a control inside a control, which a screen reader does
              not announce (axe nested-interactive). */}
          {block.term ? (
            <div className="-ms-1 mb-2">
              <GuideTerm term={block.term} newWindow={block.newWindow} whatsThis={block.whatsThis} alone />
            </div>
          ) : null}
          {renderBlock({ ...block.list, newWindow: block.newWindow, whatsThis: block.whatsThis, refs: block.refs }, `${i}-list`)}
        </GuideDetails>
      );
    // A ready-to-copy text is not a quote, so it gets a box of its own
    // (MEH-4467). The tint below is for words someone really said.
    case "message":
      return (
        <Card key={key} className="my-5 text-base leading-[1.8] text-text">
          <InlineBold text={block.text} idBase={key} refs={block.refs} />
        </Card>
      );
    case "blockquote":
      return (
        <Box as="blockquote" tone="tint" corner="card" bare
          key={key}
          className="px-4 py-3 my-5 text-base sm:text-lg leading-[1.8] italic text-text"
        >
          <InlineBold text={block.text} idBase={key} refs={block.refs} />
        </Box>
      );
    case "hr":
      // MEH-2833 (seed layer, board 2): a section break between two parts of
      // a guide is a small centred bloom instead of a hairline — the magazine
      // dinkus. Decoration only (aria-hidden, as the card asks): a screen
      // reader no longer hears a separator. The next part opens with a heading
      // in business-story, and with a bold numbered paragraph in the other
      // two guides. `[&+*]:mt-4` sets the next block's top margin to 16px
      // (a heading has mt-8 of its own), so the mark sits midway: the prose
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
          <InlineBold text={block.text} idBase={key} refs={block.refs} />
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
 * @param {{ blocks: Array<{ type: string, id?: string, text?: string, items?: string[] }> }} props
 */
export function GuideBlocks({ blocks }) {
  // Design pass 3 (10/12): a heading with an `id` opens a <section> that runs
  // to the next one, so the jump row's active tab follows the whole section
  // (SectionAnchorNav watches its targets), not only the heading line.
  const out = [];
  let open = null;
  /** @type {"h2" | "h3"} */
  let sub = "h2";
  blocks.forEach((block, i) => {
    if (block.type === "h3" && block.id) {
      open = { id: block.id, children: [] };
      out.push({ section: open });
    }
    if (block.type === "h2") sub = "h3";
    const node = renderBlock(block, i, sub);
    if (open) open.children.push(node);
    else out.push({ node });
  });
  return (
    <div>
      {out.map(({ section, node }) =>
        section ? (
          <section
            key={section.id}
            id={section.id}
            // The jump row is sticky under the header: land the heading 12px
            // under it (the heading's mt-8 collapses through the section's top).
            className="scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,56px)_+_12px)]"
          >
            {section.children}
          </section>
        ) : (
          node
        ),
      )}
    </div>
  );
}

/**
 * @param {{ title: string, subtitle?: string, readMinutes: number,
 *   blocks: Array<{ type: string, key?: string, id?: string, text?: string, items?: string[] }>,
 *   slug?: string, backHref?: string }} props
 */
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
  // Design pass 3 (10/12): a guide with five or more numbered sections gets a
  // sticky jump row (the /join/orders pattern), and «סעיף N» in its text
  // links to section N. Only headings the page gave an `id` count.
  const sections = shown.flatMap((b) =>
    "id" in b && b.type === "h3" && b.id ? [{ id: b.id, text: String(b.text ?? "") }] : [],
  );
  const jump = sections.length >= 5 ? sections : [];
  const refs = jump.length
    ? Object.fromEntries(jump.map((b) => [String(b.text).match(/^\d+/)?.[0], b.id]).filter(([n]) => n))
    : undefined;
  const body = refs ? shown.map((b) => ({ ...b, refs })) : shown;
  const locale = await getLocale();
  const related = (RELATED_GUIDES[slug] ?? [])
    .map((s) => BUSINESS_GUIDES.find((g) => g.slug === s))
    .filter(Boolean);
  return (
    <section className="min-h-svh bg-background text-text">
      {slug ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildGuideArticleJsonLd({
          title, description: subtitle, url: urlForLocalePath(guidePath(slug), locale), locale,
        })) }} />
      ) : null}
      <article className="read-lines max-w-read-page mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <ReadingProgress />
        {slug && <RememberGuide href={guidePath(slug)} />}
        {slug && <AssistantSubject subject={guideSubject(slug.replaceAll("-", "_"), title)} />}
        <header className="mb-8 sm:mb-10">
          <p className="text-xs sm:text-sm mb-3 text-accent">
            {t("eyebrow", { minutes: readMinutes })}
          </p>
          <PageTitle kind="page" className="mb-3">
            {title}
          </PageTitle>
          {subtitle ? (
            <p className="italic text-lg sm:text-lg leading-relaxed text-text/90">
              {subtitle}
            </p>
          ) : null}
        </header>

        {jump.length > 0 ? (
          <SectionAnchorNav
            ariaLabel={t("jump_label")}
            className="-mx-4 mb-6 px-4 sm:-mx-6 sm:px-6"
            items={jump.map((b) => ({ id: b.id, label: b.text }))}
          />
        ) : null}

        <GuideBlocks blocks={body} />

        {related.length > 0 ? (
          <nav aria-labelledby="related-guides-heading" className="mt-14 sm:mt-16" data-testid="related-guides">
            <SectionHeading id="related-guides-heading" size="content" className="mb-4">
              {t("related_heading")}
            </SectionHeading>
            {/* Design pass 3 (10/12): one short row per guide (title and read
                time), not three full cards; the preview stays on the index. */}
            <Box as="ul" tone="white" corner="card" className="divide-y divide-border">
              {related.map((g) => (
                <li key={g.slug}>
                  <LocaleLink
                    href={guidePath(g.slug)}
                    data-testid={`guide-card-${g.slug}`}
                    className="flex items-center gap-3 min-h-[56px] px-4 py-3 focus-ring"
                  >
                    <div className="min-w-0 flex-1">
                      <Heading level={3} size={4}>
                        {tAll(`guides.${g.nsKey}.title`)}
                      </Heading>
                      <span className="block text-xs text-accent mt-0.5">
                        {tAll("dashboard.producer.guides.minutes", { minutes: g.readMinutes })}
                      </span>
                    </div>
                    <CaretLeft size={18} aria-hidden="true" className="shrink-0 text-primary ltr:rotate-180" />
                  </LocaleLink>
                </li>
              ))}
            </Box>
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
