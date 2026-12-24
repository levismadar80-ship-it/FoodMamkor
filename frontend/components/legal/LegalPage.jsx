// @ts-check
/**
 * Module:   LegalPage
 * Purpose:  The shell of the three legal pages (privacy, terms, accessibility):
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
import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react/ssr";
import SectionHeading from "@/components/ui/SectionHeading";
import PageTitle from "@/components/ui/PageTitle";

/**
 * @param {{
 *   testId: string,
 *   heading: string,
 *   dateLines: string[],
 *   sections: { id: string, title: string, body: import("react").ReactNode }[],
 * }} props
 */
export default function LegalPage({ testId, heading, dateLines, sections }) {
  const t = useTranslations("common");
  return (
    <section className="min-h-svh" data-testid={testId}>
      <div className="max-w-3xl mx-auto px-4 py-16">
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

        {/* Long documents: jump to a section instead of scrolling past them all. */}
        {sections.length > 4 && (
          <details className="group mb-4 bg-surface rounded-lg border border-border" data-testid="legal-contents">
            <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-3 px-7 py-3 font-semibold text-text rounded-lg focus-ring [&::-webkit-details-marker]:hidden">
              {t("contents")}
              <CaretDown
                size={18}
                aria-hidden="true"
                className="shrink-0 text-primary transition-transform group-open:rotate-180 motion-reduce:transition-none"
              />
            </summary>
            <nav aria-label={t("contents")} className="px-7 pb-3">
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
          </details>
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
              <div className="text-text/85 leading-relaxed">{section.body}</div>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
