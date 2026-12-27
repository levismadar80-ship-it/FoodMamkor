// @ts-check
"use client";
/**
 * FieldAction — one field with its button inside it, in one white pill.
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
 * `onDark`: on the dark green footer, where a white ring marks focus.
 *
 * `clear`: an X beside the button while the field has text (a search that opens
 * with the last words in it). It empties the field and leaves the cursor there.
 */

import { forwardRef, useRef } from "react";
import { X } from "@phosphor-icons/react";
import Button from "./Button";
import IconButton from "./IconButton";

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
  const look = onDark
    ? "bg-surface focus-within:ring-2 focus-within:ring-white/70 focus-within:ring-offset-2 focus-within:ring-offset-primary-dark"
    : "border border-control bg-surface-card focus-within:border-primary focus-within:ring-1 focus-within:ring-primary";
  return (
    <div ref={box} className={`flex items-center rounded-full p-1 ${look}`}>
      <label htmlFor={id} className="sr-only">{label}</label>
      {/* MEH-976: plaintext bidi: a Hebrew placeholder reads RTL, a typed address LTR. */}
      <input
        ref={ref}
        id={id}
        placeholder={placeholder}
        className="min-h-11 min-w-0 flex-1 rounded-full bg-transparent px-4 text-base text-text outline-none [unicode-bidi:plaintext] placeholder:text-muted [&::-webkit-search-cancel-button]:hidden"
        {...rest}
      />
      {clear && rest.value ? (
        <IconButton
          label={clear.label}
          onClick={() => {
            clear.onClear();
            box.current?.querySelector("input")?.focus();
          }}
          className="me-2 shrink-0 rounded-full p-1 text-fg-muted hover:text-text"
        >
          <X size={16} aria-hidden="true" />
        </IconButton>
      ) : null}
      <Button type="submit" size="sm" loading={loading} className="shrink-0">{action}</Button>
    </div>
  );
});

export default FieldAction;
