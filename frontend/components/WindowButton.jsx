// @ts-check
"use client";
/**
 * Module:   WindowButton
 * Purpose:  One press that opens a short window with a title and an X (from the
 *           bottom on a phone). The
 *           caller draws the button (`trigger`), this owns open and close.
 * Does NOT: decide how the button looks, or load what the window shows
 *           (`onOpen` is there for that).
 * Related:  components/NavigateButton.jsx · components/business/EntityTicket.jsx
 *           (TicketWindowAction)
 * History:  MEH-4821 (Sapir 1/1/2027: one «ניווט» on the whole site).
 */
import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import Dialog from "@/components/ui/Dialog";
import WindowHead from "@/components/ui/WindowHead";

/**
 * @param {{
 *   title: string, testId: string, onOpen?: () => void,
 *   trigger: (props: { onClick: () => void, "aria-haspopup": "dialog", "data-testid": string }) => import("react").ReactNode,
 *   children: import("react").ReactNode,
 * }} props
 */
export default function WindowButton({ title, testId, onOpen, trigger, children }) {
  const tAria = useTranslations("common.aria");
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const close = () => setOpen(false);
  return (
    <>
      {trigger({ onClick: () => { onOpen?.(); setOpen(true); }, "aria-haspopup": "dialog", "data-testid": testId })}
      {open && (
        <Dialog labelledBy={titleId} size="sm" mobileSheet onClose={close} testId={`${testId}-window`} interrupt>
          <WindowHead id={titleId} title={title} onClose={close} closeLabel={tAria("close")} />
          <div className="mt-4">{children}</div>
        </Dialog>
      )}
    </>
  );
}
