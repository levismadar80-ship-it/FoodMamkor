// @ts-check
/**
 * Module:   AutoConfirmNote
 * Purpose:  The order sheet's «אישור אוטומטי» note above the send button: a
 *           tinted row with a check icon, a short bold title and one line,
 *           shown only for a business that confirms orders automatically.
 * Does NOT: decide when it shows (OrderSheet's afterSendKey does), or render
 *           the plain «אחרי השליחה…» line of a business that confirms by hand.
 * Related:  components/public/OrderSheet.jsx (footer), backend menu `auto_confirm`.
 * History:  MEH-4467 (15/12/2026, Sapir: «לא כדאי לעצב את זה יותר יפה ומסודר?»).
 */
import { CheckCircle } from "@phosphor-icons/react";
import { uiNames } from "@/components/ui/UiNames";
import Box from "@/components/ui/Box";

/** @param {{ title: string, body: string }} props */
export default function AutoConfirmNote({ title, body }) {
  return (
    <Box tone="tint" corner="card"
      className="mb-3 flex items-start gap-2.5 px-3 py-2.5"
      data-testid="order-sheet-after-send"
    >
      <CheckCircle aria-hidden="true" weight="fill" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
      <p className="text-xs leading-relaxed text-text">
        <span className="font-semibold text-primary">{title}</span>
        <span className="block">{uiNames(body)}</span>
      </p>
    </Box>
  );
}
