// @ts-check
/**
 * Purpose: One titled topic inside a filter sheet: a line above it, a heading that stands out, its options.
 *          `fold`: a long topic few people need is one closed row until tapped (ui/DisclosureRow).
 */
import { useState } from "react";

import DisclosureRow from "@/components/ui/DisclosureRow";
import Heading from "@/components/ui/Heading";

/** A shared heading and rhythm for every topic in a filter sheet.
 * `startOpen` counts when the sheet opens: a folded topic with a choice that is on is not hidden,
 * and switching the choice off does not close it under the finger.
 * @param {{ title?: string | null, children: import("react").ReactNode, className?: string, fold?: boolean, startOpen?: boolean, testId?: string }} props */
export default function FilterSheetSection({ title = null, children, className = "", fold = false, startOpen = false, testId }) {
  const [openAtFirst] = useState(startOpen);
  const heading = title && <Heading level={3} size={4} variant="sans" className="!text-base !font-semibold !text-text">{title}</Heading>;
  if (fold) {
    return (
      <section className={`mt-3 ${className}`.trim()}>
        <DisclosureRow label={heading} defaultOpen={openAtFirst} testId={testId}>
          <div className="space-y-2">{children}</div>
        </DisclosureRow>
      </section>
    );
  }
  return (
    <section className={`mt-3 space-y-2 border-t border-border pt-3 ${className}`.trim()}>
      {heading}
      {children}
    </section>
  );
}
