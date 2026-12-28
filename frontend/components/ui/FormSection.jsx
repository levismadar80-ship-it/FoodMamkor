// @ts-check
/**
 * Module:   FormSection
 * Purpose:  One titled part of a long owner form («מתי ואיפה»): a white card
 *           with the part's h2 and its fields. All parts stay open on one page.
 * Does NOT: clip its content. City and address suggestion lists open past the
 *           card's edge, so it carries no overflow-hidden (which is why it is
 *           not built on ui/cardSurface.js). Not an accordion and not a step.
 * Related:  components/EventForm.jsx, components/ExperienceForm.jsx,
 *           ui/ChoiceDisclosure.jsx.
 * History:  MEH-4467, 23/12/2026 (creation; Sapir chose «עמוד אחד, שלושה חלקים»).
 */
import { useId } from "react";
import Heading from "@/components/ui/Heading";

/** @param {{ title: string, children: import("react").ReactNode, "data-testid"?: string }} props */
export default function FormSection({ title, children, ...rest }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="rounded-lg bg-surface-card py-4 px-[min(1rem,5vw)] md:p-6 space-y-5" {...rest}>
      <Heading level={2} size={3} variant="sans" id={headingId}>
        {title}
      </Heading>
      {children}
    </section>
  );
}
