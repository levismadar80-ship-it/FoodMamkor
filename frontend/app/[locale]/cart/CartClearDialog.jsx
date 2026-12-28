// @ts-check
"use client";
/**
 * Module:   CartClearDialog
 * Purpose:  The question before one business's cart is emptied on /cart:
 *           «לרוקן את העגלה של «…»?», «לרוקן» / «ביטול». The bin in the card's
 *           corner opens it, so a tap meant for «להמשך ההזמנה» never empties
 *           a cart (Sapir 22/12/2026, wording approved word for word).
 * Does NOT: empty anything itself: `onConfirm` does (CartBusinessCard,
 *           clearSavedCart). Focus starts on «ביטול» (Dialog contract), so
 *           Enter never empties a cart by accident. Where focus goes once
 *           «לרוקן» removed the card: CartBusinessCard `clear`.
 * Name:     isolated (FSI … PDI, what <bdi> does): a name that ends in Latin or digits («… AI 13/12»)
 *           would otherwise pull «» and «?» into its own direction on a phone.
 * History:  22/12/2026 (the /cart design pass, Sapir «מאשרת»)
 */

import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";

// Unicode first-strong isolate and its pop: the name keeps its own direction
// without moving the «» and «?» around it. next-intl takes only text here.
const FSI = "\u2068";
const PDI = "\u2069";

/** @param {{ name: string, onConfirm: () => void, onClose: () => void }} props */
export default function CartClearDialog({ name, onConfirm, onClose }) {
  const t = useTranslations("cart");
  return (
    <Dialog labelledBy="cart-clear-title" size="sm" onClose={onClose} className="space-y-4" testId="cart-clear-dialog">
      <div className="space-y-2">
        <p id="cart-clear-title" className="font-medium text-base text-text">{t("clear_confirm_title", { name: `${FSI}${name}${PDI}` })}</p>
        <p className="text-sm text-fg-muted">{t("clear_confirm_body")}</p>
      </div>
      <ActionRow>
        <Button variant="danger" onClick={onConfirm} data-testid="cart-clear-confirm">
          {t("clear_confirm_yes")}
        </Button>
        <Button variant="outlined" data-autofocus onClick={onClose}>
          {t("clear_confirm_no")}
        </Button>
      </ActionRow>
    </Dialog>
  );
}
