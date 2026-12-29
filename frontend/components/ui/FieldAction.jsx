// @ts-check
"use client";
/**
 * FieldAction — one field with its button inside it, in one pill.
 *
 * Module:   FieldAction
 * Purpose:  A form that is one short field and one action on it (join by email,
 *           search in a list). The field's name is written inside it and the
 *           label stays for screen readers (`label`).
 * Does NOT: own the <form>, its state or its messages. Not for a form with a
 *           second field, a tick box between the field and the button, or an
 *           error under the field: there the label stands above (ui/Input.jsx).
 * Used by:  Footer.jsx (newsletter), OfferScopedSearch.jsx.
 * History:  MEH-4467 (Sapir 26/12/2026: the button as in Shopify's form).
 *
 * `onDark`: on the dark green footer. See-through with a thin light line, 46px
 * high, with Button's `onDark` (cream; near-black in the dark theme). A white
 * ring marks focus, and a gold one the button, whose own green ring is lost on
 * the footer. The white pill it had was the loudest thing there (28/12/2026).
 * Input and button stay 44px.
 *
 * `clear`: an X beside the button while the field has text (a search that opens
 * with the last words in it). It empties the field and leaves the cursor there.
 */

import { forwardRef, useRef } from "react";
import { X } from "@phosphor-icons/react";
import Button from "./Button";
import IconButton from "./IconButton";

const LOOKS = {
  light: {
    box: "border border-control bg-surface-card p-1 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary",
    input: "text-text placeholder:text-muted",
    clear: "text-fg-muted hover:text-text",
    button: "primary",
    buttonFocus: "",
  },
  dark: {
    box: "border border-green-100/80 focus-within:ring-2 focus-within:ring-white/70 focus-within:ring-offset-2 focus-within:ring-offset-primary-dark",
    input: "text-background placeholder:text-green-100",
    clear: "text-green-100 hover:text-white",
    button: "onDark",
    buttonFocus: "focus-visible:ring-2 focus-visible:ring-gold-on-dark focus-visible:ring-offset-2 focus-visible:ring-offset-primary-dark",
  },
};

/**
 * @type {import("react").ForwardRefExoticComponent<{
 *   id: string,
 *   label: string,
 *   action: string,
 *   loading?: boolean,
 *   onDark?: boolean,
 *   clear?: { label: string, onClear: () => void },
 * } & import("react").InputHTMLAttributes<HTMLInputElement> & import("react").RefAttributes<HTMLInputElement>>}
 */
const FieldAction = forwardRef(function FieldAction(
  { id, label, action, loading = false, onDark = false, clear, placeholder = label, ...rest },
  ref,
) {
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  const look = onDark ? LOOKS.dark : LOOKS.light;
  return (
    <div ref={box} className={`flex items-center rounded-full ${look.box}`}>
      <label htmlFor={id} className="sr-only">{label}</label>
      {/* MEH-976: plaintext bidi: a Hebrew placeholder reads RTL, a typed address LTR. */}
      <input
        ref={ref}
        id={id}
        placeholder={placeholder}
        className={`min-h-11 min-w-0 flex-1 rounded-full bg-transparent px-4 text-base outline-none [unicode-bidi:plaintext] [&::-webkit-search-cancel-button]:hidden ${look.input}`}
        {...rest}
      />
      {clear && rest.value ? (
        <IconButton
          label={clear.label}
          onClick={() => {
            clear.onClear();
            box.current?.querySelector("input")?.focus();
          }}
          className={`me-2 shrink-0 rounded-full p-1 ${look.clear}`}
        >
          <X size={16} aria-hidden="true" />
        </IconButton>
      ) : null}
      <Button type="submit" variant={look.button} size="sm" loading={loading} className={`shrink-0 max-w-[60%] ${look.buttonFocus}`}>{action}</Button>
    </div>
  );
});

export default FieldAction;
