// @ts-check
/**
 * Module:   LegalPage
 * Purpose:  The shell of the legal pages (privacy, terms, terms/business,
 *           accessibility):
 *           the page heading, its date line(s), and one card per section with
 *           an h2.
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
  return (
    <section className="min-h-svh" data-testid={testId}>
      <div className="read-lines max-w-read-page mx-auto px-4 py-16">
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

        {/* Long documents: jump to a section instead of scrolling past them all. */}
        {contentsLabel && sections.length > 4 && (
          <DisclosureRow label={contentsLabel} look="card" testId="legal-contents" className="mb-4">
            <nav aria-label={contentsLabel}>
              <ul>
                {sections.map((section) => (
                  <li key={section.id}>
                    <a
                      href={`#${section.id}`}
                      className="flex min-h-touch items-center text-primary underline underline-offset-4"
                    >
                      {section.title}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </DisclosureRow>
        )}

        <div className="space-y-4">
          {sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="scroll-mt-24 bg-surface rounded-lg p-7 border border-border shadow-sm"
            >
              <SectionHeading size="content" className="mb-3">
                {section.title}
              </SectionHeading>
              <div className="max-w-read text-text/85 leading-relaxed">{section.body}</div>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
