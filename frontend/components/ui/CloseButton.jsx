// @ts-check
/**
 * Module:   CloseButton
 * Purpose:  The «×» that closes a window, a panel or a notice. One size, one
 *           weight, one colour, one hover and one focus ring, everywhere. On
 *           28/12/2026 the site had it in five icon sizes, two weights and six
 *           hover colours (MEH-4467, Sapir: one look, forced).
 * Does NOT: take an icon or a look. `className` is the place only (absolute,
 *           margins, a width it is hidden at).
 * Related:  icon-look.js («close»), IconButton.jsx. The «×» over a photo is
 *           overlay-icon-button.js; the one that removes a chosen item or
 *           clears a field stays with its field (FieldAction, AppliedFilterPill).
 *
 * @example
 * <CloseButton label={t("common.aria.close")} onClick={onClose} className="absolute top-3 end-3" />
 */
import { forwardRef } from "react";
import { X } from "@phosphor-icons/react";
import IconButton from "./IconButton";

const CloseButton = forwardRef(
  /**
   * @param {Omit<import("./IconButton").IconButtonProps, "look" | "children">} props
   * @param {any} ref
   */
  function CloseButton(props, ref) {
    return (
      <IconButton ref={ref} {...props} look="close">
        <X size={20} aria-hidden="true" />
      </IconButton>
    );
  },
);

export default CloseButton;
