// @ts-check
"use client";

/**
 * Module:   DoneMessage
 * Purpose:  The one «נשלח» / «בוצע» message that takes the place of a form:
 *           what happened → one line on what comes next → optional details →
 *           the way on. It keeps the form's own frame, edge and button width,
 *           so the form reads as answered and not as swapped for loose centred
 *           lines (Sapir 24/12, MEH-4467). It also moves focus to itself, and
 *           comes into view when the pressed button was far down the page
 *           (heading="page" starts at the top, like any new page).
 *             heading="page"    h1, the message is the whole page
 *             heading="step"    h2 at page size, inside a wizard
 *             heading="section" h2 inside a page that keeps its own title
 *             heading="panel"   h3 inside a sheet or a card
 *           Actions are stacked, the wanted one first (button-row rules 2, 3).
 * Does NOT: serve a page opened from a mail link (components/StatusPage.jsx,
 *           centred) or a «נשמר» line beside a form that stays on screen
 *           (ui/InlineMessage.jsx). Carries no copy of its own.
 * Guard:    __tests__/DoneMessageGuard.test.js.
 *
 * @example
 * if (sent) return (
 *   <DoneMessage heading="page" title={t("sent_title")} body={t("sent_body")}
 *     primary={{ href: "/", label: t("home") }} />
 * );
 */
import { useId, useLayoutEffect, useRef } from "react";
import { Link } from "@/i18n/navigation";
import Button, { buttonLook } from "@/components/ui/Button";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";

const SECTION_SIZE = { step: "page", section: "content", panel: "tool" };
// Under this the title sits below the sticky site header.
const HEADER_PX = 80;

/** @typedef {{ label: import("react").ReactNode, href?: string, onClick?: () => void, testId?: string, variant?: string }} DoneAction */

/** @param {{ heading: string, id: string, children: import("react").ReactNode }} props */
function Title({ heading, id, children }) {
  if (heading === "page") return <PageTitle kind="page" id={id}>{children}</PageTitle>;
  return (
    <SectionHeading id={id} as={heading === "panel" ? "h3" : "h2"} size={SECTION_SIZE[heading]} className={heading === "step" ? "leading-tight" : ""}>
      {children}
    </SectionHeading>
  );
}

/** @param {{ action?: DoneAction, variant: string }} props */
function DoneButton({ action, variant }) {
  if (!action) return null;
  const look = action.variant ?? variant;
  if (action.href) {
    return (
      <Link href={action.href} data-testid={action.testId} className={`${buttonLook(look, "lg")} w-full`}>
        {action.label}
      </Link>
    );
  }
  return (
    <Button variant={look} size="lg" className="w-full" onClick={action.onClick} data-testid={action.testId}>
      {action.label}
    </Button>
  );
}

/** @param {{ heading?: "page" | "step" | "section" | "panel", title: import("react").ReactNode, body?: import("react").ReactNode, bodyTestId?: string, children?: import("react").ReactNode, primary?: DoneAction, secondary?: DoneAction, testId?: string }} props */
export default function DoneMessage({ heading = "section", title, body, bodyTestId, children, primary, secondary, testId }) {
  const top = useRef(/** @type {HTMLDivElement | null} */ (null));
  const arrived = useRef(false);
  const titleId = useId();
  // The pressed button is gone: a screen reader starts here. Once: a page kept
  // alive runs its effects again on Back, and must keep its place then. Before the paint: the form above
  // it is gone, and a passive effect showed the footer for one frame (MEH-4467).
  useLayoutEffect(() => {
    const el = top.current;
    if (!el || arrived.current) return;
    arrived.current = true;
    el.focus({ preventScroll: true });
    if (heading === "page") {
      window.scrollTo(0, 0);
      return;
    }
    const { top: y, height } = el.getBoundingClientRect();
    const half = window.innerHeight / 2;
    // A short message in the middle keeps what it belongs to in sight above it.
    if (y < HEADER_PX || y > half) el.scrollIntoView?.({ block: height < half ? "center" : "start" });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);
  return (
    <div ref={top} tabIndex={-1} role="group" aria-labelledby={titleId} className="grid gap-6 text-start outline-none scroll-mt-24" data-testid={testId} data-done-message="">
      <div className="grid gap-2">
        <Title heading={heading} id={titleId}>{title}</Title>
        {body && <p className="text-fg-muted" data-testid={bodyTestId}>{body}</p>}
      </div>
      {children}
      {(primary || secondary) && (
        <div className="grid gap-3" data-chat-hide="">
          <DoneButton action={primary} variant="primary" />
          <DoneButton action={secondary} variant="outlined" />
        </div>
      )}
    </div>
  );
}
