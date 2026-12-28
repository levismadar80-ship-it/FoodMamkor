// @ts-check
"use client";
/**
 * Module:   RescueDisclosure
 * Purpose:  A full-width row that opens what is under it, on the surprise bags
 *           screen: a title, an optional grey line, a chevron.
 * Does NOT: hold the open state: a caller opens it from outside too (a skip
 *           that has to ask a question inside it).
 * Related:  RescueScheduleStrip.jsx · RescuePublishForm.jsx · RescueSettings.jsx
 * History:  MEH-4480 (creation).
 */
import { useId } from "react";
import { CaretDown } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import SmallTitle from "@/components/ui/SmallTitle";

/**
 * @param {{ title: string, sub?: string, open: boolean, onToggle: () => void, testId: string, className?: string, children?: import("react").ReactNode }} props
 */
export default function RescueDisclosure({ title, sub, open, onToggle, testId, className = "", children }) {
  const panelId = useId();
  return (
    <div>
      <Pressable
        onClick={onToggle}
        aria-expanded={open}
        aria-controls={panelId}
        data-testid={testId}
        className={`flex w-full min-h-[52px] items-center justify-between gap-3 text-start focus-ring rounded-sm ${className}`}
      >
        <span className="min-w-0">
          <SmallTitle as="span" className="block">{title}</SmallTitle>
          {sub && <span className="block text-sm text-fg-muted">{sub}</span>}
        </span>
        <CaretDown size={18} aria-hidden="true" className={`shrink-0 text-primary transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} />
      </Pressable>
      <div id={panelId} hidden={!open}>
        {open && children}
      </div>
    </div>
  );
}
