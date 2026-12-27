// @ts-check
"use client";

/**
 * Module:   use-open-on-hash
 * Purpose:  Opens a closed <details> and brings it into view when the address
 *           ends in one of its ids, on arrival and on a later tap of a plain
 *           `<a href="#…">`.
 * Does NOT: hear a router Link to the same page (Next fires no `hashchange`
 *           for it; components/mcp/McpGuide.jsx listens to the click instead).
 * Related:  components/ui/FoldCard.jsx, components/GuideDetails.jsx.
 * History:  MEH-4467 (one copy of two).
 */

import { useEffect, useRef } from "react";

/**
 * @param {readonly string[]} ids  without the «#»
 * @returns {import("react").RefObject<HTMLDetailsElement | null>}
 */
export function useOpenOnHash(ids) {
  const ref = useRef(/** @type {HTMLDetailsElement | null} */ (null));
  const key = ids.join(" "); // an id holds no space, so a fresh array does not re-run this
  useEffect(() => {
    if (!key) return undefined;
    const openIfTarget = () => {
      if (!ref.current || !key.split(" ").includes(window.location.hash.slice(1))) return;
      ref.current.open = true;
      ref.current.scrollIntoView({ block: "start" });
    };
    openIfTarget();
    window.addEventListener("hashchange", openIfTarget);
    return () => window.removeEventListener("hashchange", openIfTarget);
  }, [key]);
  return ref;
}
