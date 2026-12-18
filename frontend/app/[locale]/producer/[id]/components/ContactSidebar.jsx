// @ts-check
import { useEffect, useRef } from "react";
import ContactCard from "./ContactCard";
import BusinessChatPrompt from "./BusinessChatPrompt";
import { signatureProductOf } from "@/lib/signature-product";

/**
 * Desktop-only sticky wrapper around the shared ContactCard — the second
 * cell of ProducerDetail's two-column grid at lg+. On mobile/tablet the
 * card is mounted inline by ProducerDetail (the sticky-bar IO target), so
 * this wrapper is hidden below lg to keep exactly one primary CTA visible
 * per viewport (MEH-1146 chunk A). All card chrome + contact affordances
 * live in ContactCard.
 */
export default function ContactSidebar({ producer, isVacation }) {
  const stackRef = useRef(/** @type {HTMLDivElement | null} */ (null));

  useEffect(() => {
    const stack = stackRef.current;
    if (!stack || typeof ResizeObserver === "undefined") return;
    const updateStickyFit = () => {
      const top = Number.parseFloat(getComputedStyle(stack).top);
      // Leave this stack in normal document flow rather than pinning controls
      // below a short viewport. ResizeObserver also catches text reflow.
      const height = stack.getBoundingClientRect().height;
      const fits = height > 0 && Number.isFinite(top)
        && top + height <= window.innerHeight;
      stack.toggleAttribute("data-sticky-fit", fits);
    };
    const observer = new ResizeObserver(updateStickyFit);
    observer.observe(stack);
    // The header and section tabs publish live offsets on the root. Their
    // height can change without resizing either this stack or the viewport.
    const root = document.documentElement;
    const chromeOffsets = () =>
      [root.style.getPropertyValue("--chrome-top"), root.style.getPropertyValue("--section-nav-h")].join("|");
    let chrome = chromeOffsets();
    const chromeObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
      const next = chromeOffsets();
      if (next === chrome) return;
      chrome = next;
      updateStickyFit();
    });
    chromeObserver?.observe(root, { attributes: true, attributeFilter: ["style"] });
    updateStickyFit();
    window.addEventListener("resize", updateStickyFit);
    return () => {
      observer.disconnect();
      chromeObserver?.disconnect();
      window.removeEventListener("resize", updateStickyFit);
      stack.removeAttribute("data-sticky-fit");
    };
  }, []);

  return (
    <aside className="hidden lg:block" data-testid="contact-sidebar">
      {/* MEH-4547: below the header and the section tab bar, which now sticks on desktop too. */}
      <div ref={stackRef} className="lg:data-[sticky-fit]:sticky lg:top-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px)_+_16px)]">
        {/* MEH-1649: the MEH-1600 closed-state context line used to mount here,
            directly above the card. It rendered as text floating on the cream
            background, detached from the "שליחת הודעה" button it explains
            (Sapir 27/07: "מוזר מה שכתוב מלמעלה"). It now lives inside
            ContactCard under the primary CTA — one mount serving both
            viewports. When the stack fits, the wrapping <aside> still preserves
            the MEH-1546 sticky-travel constraint. */}
        <ContactCard producer={producer} isVacation={isVacation} />
        {/* Sapir 16/12 (card): the AI assistant box under the card on desktop,
            seen on the first screen; below lg it stays under «שאלות נפוצות»
            (BusinessQuestions). It hides itself on a preview or an
            unapproved page. */}
        <BusinessChatPrompt producer={producer} signatureProduct={signatureProductOf(producer)} className="mt-4" />
      </div>
    </aside>
  );
}
