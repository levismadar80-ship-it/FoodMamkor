// @ts-check
/**
 * Module:   LegalPage
 * Purpose:  The shell of the legal pages (privacy, terms, terms/business,
 *           accessibility):
 *           the page heading, its date line(s), and plain sections with an h2
 *           each. A long page also gets its list of sections: beside the
 *           text from lg up, a closed row above it below lg.
 * Does NOT: hold any copy (each page passes its own translated strings),
 *           build metadata (lib/legal-page-metadata.js), or own the pages'
 *           mailto links (privacy and terms style theirs differently).
 * Related:  app/[locale]/{privacy,terms,accessibility}/page.js (callers);
 *           e2e/flows/manual/legal.spec.ts (the page test ids).
 * History:  MEH-3623 (creation: the three pages carried the same 20-line
 *           shell; clone-baseline listed privacy↔terms at 18 windows).
 */
import DisclosureRow from "@/components/ui/DisclosureRow";
import SectionHeading from "@/components/ui/SectionHeading";
import PageTitle from "@/components/ui/PageTitle";

/** @param {{ sections: { id: string, title: string }[], rowClass: string }} props */
function SectionLinks({ sections, rowClass }) {
  return (
    <ul>
      {sections.map((section) => (
        <li key={section.id}>
          <a href={`#${section.id}`} className={rowClass}>
            {section.title}
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * A closed row above the text below lg, a list that stays beside it from lg.
 * @param {{ label: string, sections: { id: string, title: string }[] }} props
 */
function Contents({ label, sections }) {
  return (
    <div>
      <DisclosureRow label={label} look="card" testId="legal-contents" className="mb-8 lg:hidden">
        <nav aria-label={label}>
          <SectionLinks sections={sections} rowClass="flex min-h-touch items-center text-primary underline underline-offset-4" />
        </nav>
      </DisclosureRow>
      <nav
        aria-label={label}
        data-testid="legal-contents-side"
        data-own-scroll=""
        // The 4px at the sides and the end hold the focus ring, which this scrolling box cuts.
        className="hidden lg:block sticky top-24 max-h-[calc(100svh-8rem)] overflow-y-auto -mx-1 px-1 pb-1"
      >
        <p className="mb-2 font-semibold text-text" aria-hidden="true">{label}</p>
        <SectionLinks sections={sections} rowClass="block rounded-sm py-1.5 text-sm text-fg-muted hover:text-primary hover:underline underline-offset-4 focus-ring" />
      </nav>
    </div>
  );
}

/**
 * @param {{
 *   testId: string,
 *   heading: string,
 *   dateLines: string[],
 *   intro?: import("react").ReactNode,
 *   sections: { id: string, title: string, body: import("react").ReactNode }[],
 *   contentsLabel?: string,
 * }} props
 */
export default function LegalPage({ testId, heading, dateLines, intro, sections, contentsLabel }) {
  const contents = contentsLabel && sections.length > 4 ? contentsLabel : null;
  return (
    <section className="min-h-svh" data-testid={testId}>
      <div className={`read-lines mx-auto px-4 py-16 ${contents ? "max-w-3xl lg:max-w-5xl" : "max-w-read-page"}`}>
        <PageTitle kind="page" className="mb-2">
          {heading}
        </PageTitle>
        {dateLines.map((line, i) => (
          <p
            key={`${i}-${line}`}
            className={`text-fg-muted ${i === dateLines.length - 1 ? "mb-12" : "mb-1"}`}
          >
            {line}
          </p>
        ))}

        {/* MEH-4815: /terms/business opens with one paragraph on how it relates to /terms. */}
        {intro ? <p className="text-text/85 leading-relaxed mb-8">{intro}</p> : null}
        <div className={contents ? "lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-14" : undefined}>
          {/* Long documents: jump to a section instead of scrolling past them all. */}
          {contents && <Contents label={contents} sections={sections} />}

          <div className="min-w-0 space-y-10">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-24">
                <SectionHeading size="content" className="mb-3">
                  {section.title}
                </SectionHeading>
                <div className="max-w-read text-text/85 leading-relaxed">{section.body}</div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
