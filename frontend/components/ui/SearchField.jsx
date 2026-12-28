// @ts-check
"use client";

/**
 * Module:   ui/SearchField
 * Purpose:  Search inside a page: ui/Input with a magnifying glass, the search
 *           keyboard, no autofill, and Escape that clears.
 * Used by:  no screen yet (product, order, help and admin list searches).
 * Does NOT: filter or fetch; not the header's site search, /map, a field with
 *           suggestions, or a search with its own submit button (FieldAction).
 * History:  MEH-4467 (28/12/2026)
 */

import { forwardRef } from "react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import Input from "./Input";

/**
 * @typedef {{
 *   value: string,
 *   onValueChange: (value: string) => void,
 *   label?: import("react").ReactNode,
 *   size?: "md" | "sm",
 *   className?: string,
 *   testId?: string,
 *   onKeyDown?: (e: import("react").KeyboardEvent<HTMLInputElement>) => void,
 *   [rest: string]: any,
 * }} SearchFieldProps
 *   label or "aria-label", one of the two. className places the whole field
 *   (margin, width, flex); testId is on the input.
 */

const SearchField = forwardRef(
  /** @param {any} props see SearchFieldProps @param {any} ref */
  function SearchField({ value, onValueChange, size = "md", className = "", testId, onKeyDown, ...rest }, ref) {
    return (
      <div className={className}>
        <Input
          ref={ref}
          autoComplete="off"
          enterKeyHint="search"
          data-testid={testId}
          {...rest}
          type="search"
          size={size}
          value={value}
          onChange={(event) => onValueChange(event.target.value)}
          onKeyDown={(event) => {
            onKeyDown?.(event);
            // With text, Escape only empties the field, so a sheet around it
            // stays open; an empty field lets it through.
            if (event.key !== "Escape" || !value) return;
            event.preventDefault();
            event.stopPropagation();
            onValueChange("");
          }}
          startAdornment={<MagnifyingGlass size={18} aria-hidden="true" />}
          // The compact field's own room ends 2px after an 18px glass.
          className={size === "sm" ? "!ps-9" : ""}
        />
      </div>
    );
  },
);

export default SearchField;
