// @ts-check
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
  return (
    <aside className="hidden lg:block" data-testid="contact-sidebar">
      {/* MEH-4547: below the header and the section tab bar, which now sticks on desktop too. */}
      <div className="lg:sticky lg:top-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px)_+_16px)]">
        {/* MEH-1649: the MEH-1600 closed-state context line used to mount here,
            directly above the card. It rendered as text floating on the cream
            background, detached from the "שליחת הודעה" button it explains
            (Sapir 27/07: "מוזר מה שכתוב מלמעלה"). It now lives inside
            ContactCard under the primary CTA — one mount serving both
            viewports. The sticky child and the <aside> are unchanged, so the
            MEH-1546 sticky-travel constraint still holds. */}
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
