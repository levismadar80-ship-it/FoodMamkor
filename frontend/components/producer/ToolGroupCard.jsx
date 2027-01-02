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
import { CaretDown } from "@phosphor-icons/react";
import MenuRow from "@/components/ui/MenuRow";
import NewToolPill from "@/components/producer/NewToolPill";

/**
 * @typedef {{ href: string, title: string, sub: string }} ToolItem
 * @typedef {{ testId: string, Icon: import("react").ElementType, title: string, sub: string, items: ToolItem[], footer?: import("react").ReactNode }} GroupProps
 */

// MEH-4467: one row of a group's card (the page draws the card).
/** @param {{ Icon: import("react").ElementType }} props */
const ToolIcon = ({ Icon }) => <Icon size={20} data-tool-icon="" aria-hidden="true" />;

/**
 * One tool: a row that links to it.
 * @param {{ href: string, testId?: string, Icon: import("react").ElementType, title: string, sub: string, footer?: import("react").ReactNode, pill?: string | string[] }} props
 */
export function ToolRow({ href, testId, Icon, title, sub, footer, pill = href }) {
  return (
    <MenuRow place="card" href={href} data-testid={testId} icon={<ToolIcon Icon={Icon} />} sub={<>{sub}{footer}</>}>
      {title}<NewToolPill href={pill} />
    </MenuRow>
  );
}

/** @param {{ items: ToolItem[], id: string }} props */
function Rows({ items, id }) {
  return (
    <ul id={id} className="border-t border-border">
      {items.map((item) => (
        <li key={item.href} className="border-b border-border last:border-b-0">
          {/* The empty 20px keep the names on the line of the group's own. */}
          <MenuRow place="card" href={item.href} icon={<span className="w-5 shrink-0" />} sub={item.sub}>
            {item.title}<NewToolPill href={item.href} />
          </MenuRow>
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
        <ToolRow href={items[0].href} Icon={Icon} title={title} sub={sub} footer={footer} pill={hrefs} />
      </div>
    );
  }

  return (
    <div data-testid={testId}>
      <MenuRow
        place="card"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((was) => !was)}
        icon={<ToolIcon Icon={Icon} />}
        sub={<>{sub}{footer}</>}
        count={<CaretDown size={20} aria-hidden="true" className={`text-primary shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />}
      >
        {title}<NewToolPill href={open ? [] : hrefs} />
      </MenuRow>
      {open && <Rows items={items} id={panelId} />}
    </div>
  );
}
