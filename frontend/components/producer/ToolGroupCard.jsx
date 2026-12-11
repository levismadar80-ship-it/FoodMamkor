// @ts-check
"use client";
/**
 * Module:   ToolGroupCard
 * Purpose:  One «כלים» card for a group of tools (MEH-3669): «אירועים» holds
 *           events + experiences, «הזדמנויות» group buys + surprise bags —
 *           the same split the bottom nav shows customers. With two or more
 *           tools the card opens in place to a row per tool; with one tool it
 *           is a plain link to it, so nobody opens a card to find one row.
 * Does NOT: decide which tools a group holds or their hrefs — the tools page
 *           passes them, so the hrefs stay written in that page file, where
 *           DashboardPlacementGuard counts them. That guard counts links,
 *           not presses: a tool inside a closed card is tab + open + row = 3
 *           presses, 2 page loads (a tool alone in its group stays 2).
 * Related:  app/[locale]/producer/dashboard/tools/page.js (the groups);
 *           components/producer/NewToolPill.jsx (one pill for the group).
 * History:  MEH-3669 (creation); MEH-4467 (a row in its group's card, not a
 *           card of its own: at 390 the tab was 3,463px of tiles; `ToolRow`
 *           is the one-tool row the page uses beside it).
 */
import { useId, useState } from "react";
import { CaretDown, CaretLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import NewToolPill from "@/components/producer/NewToolPill";
import Pressable from "@/components/ui/Pressable";

/**
 * @typedef {{ href: string, title: string, sub: string }} ToolItem
 * @typedef {{ testId: string, Icon: import("react").ElementType, title: string, sub: string, items: ToolItem[], footer?: import("react").ReactNode }} GroupProps
 */

// MEH-4467: one row of a group's card (the page draws the card).
// An inset ring: the group card clips its corners (overflow-hidden), which
// would cut the outer .focus-ring.
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary";
const ROW = `flex items-center gap-3 px-4 py-3 min-h-touch w-full text-start hover:bg-background transition ${FOCUS}`;

/** @param {{ Icon: import("react").ElementType, title: string, sub: string, pill: string | string[], footer?: import("react").ReactNode }} props */
function Text({ Icon, title, sub, pill, footer }) {
  return (
    <>
      <Icon size={22} data-tool-icon="" className="text-primary shrink-0" aria-hidden="true" />
      <span className="block flex-1 min-w-0">
        <span className="block font-semibold text-text">{title}<NewToolPill href={pill} /></span>
        <span className="block text-sm text-fg-muted">{sub}</span>
        {footer}
      </span>
    </>
  );
}

/** The forward arrow of a list row: CaretLeft points forward in RTL, flipped for LTR (directional icon exception, rtl.md). Also OwnerGuidesCard's. */
export function Forward() {
  return <CaretLeft size={16} className="shrink-0 text-fg-muted ltr:rotate-180" aria-hidden="true" />;
}

/**
 * One tool: a row that links to it.
 * @param {{ href: string, testId?: string, Icon: import("react").ElementType, title: string, sub: string, footer?: import("react").ReactNode }} props
 */
export function ToolRow({ href, testId, Icon, title, sub, footer }) {
  return (
    <Link href={href} data-testid={testId} className={ROW}>
      <Text Icon={Icon} title={title} sub={sub} pill={href} footer={footer} />
      <Forward />
    </Link>
  );
}

/** @param {{ items: ToolItem[], id: string }} props */
function Rows({ items, id }) {
  return (
    <ul id={id} className="border-t border-border">
      {items.map((item) => (
        <li key={item.href} className="border-b border-border last:border-b-0">
          <Link href={item.href} className={`flex items-center gap-3 py-3 ps-[3.25rem] pe-4 min-h-touch hover:bg-background ${FOCUS}`}>
            <span className="block flex-1 min-w-0">
              <span className="block font-semibold">{item.title}<NewToolPill href={item.href} /></span>
              <span className="block text-sm text-fg-muted">{item.sub}</span>
            </span>
            <Forward />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** @param {GroupProps} props */
export default function ToolGroupCard({ testId, Icon, title, sub, items, footer }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const hrefs = items.map((item) => item.href);

  if (items.length === 1) {
    return (
      <div data-testid={testId}>
        <Link href={items[0].href} className={ROW}>
          <Text Icon={Icon} title={title} sub={sub} pill={hrefs} footer={footer} />
          <Forward />
        </Link>
      </div>
    );
  }

  return (
    <div data-testid={testId}>
      <Pressable
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((was) => !was)}
        className={ROW}
      >
        <Text Icon={Icon} title={title} sub={sub} pill={open ? [] : hrefs} footer={footer} />
        <CaretDown
          size={20}
          aria-hidden="true"
          className={`text-primary shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </Pressable>
      {open && <Rows items={items} id={panelId} />}
    </div>
  );
}
