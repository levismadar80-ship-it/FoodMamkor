// @ts-check
"use client";

/**
 * Module:   BusinessQuestions
 * Purpose:  The business page's one question block: «שאלות נפוצות», then the
 *           AI assistant's box right under it, right after «מוצרים».
 * Does NOT: answer questions or open the chat itself — WhatsAppQuestionChips
 *           and BusinessChatPrompt do, each behind its own gate.
 * History:  MEH-4410 (creation, Sapir 07/12).
 */

import WhatsAppQuestionChips from "@/components/WhatsAppQuestionChips";
import BusinessChatPrompt from "./BusinessChatPrompt";

/**
 * BusinessQuestions — the business page's one question block (MEH-4410).
 *
 * «שאלות נפוצות» (the answers the page already holds) and, right under it,
 * the AI assistant's box, in one place right after «מוצרים». Sapir 07/12
 * (decision card): until then the assistant sat after «מוצרים» (Sapir 20/11,
 * PR #4945) and «שאלות נפוצות» far below it under «משלוחים» (MEH-3460), two
 * question blocks apart, the FAQ often holding one question. Google Maps
 * folded its Business Profile Q&A into the «Ask» (Gemini) entry; Amazon asks
 * Rufus from the product page itself.
 *
 * Both children gate themselves, so the four cells hold with no logic here:
 * FAQ + assistant → heading, questions, then the box (4 apart, not 8);
 * assistant only → the box, as before; FAQ only (preview, not approved) →
 * the FAQ section; neither → nothing.
 *
 * Sapir 16/12 (card): at lg+ the assistant box sits in the side column under
 * the contact card (ContactSidebar), so this copy is the phone/tablet one.
 *
 * @param {{ producer: any, signatureProduct?: any, hideAssistant?: boolean }} props
 */
export default function BusinessQuestions({ producer, signatureProduct = null, hideAssistant = false }) {
  return (
    <>
      <WhatsAppQuestionChips producer={producer} />
      {!hideAssistant && <BusinessChatPrompt
        producer={producer}
        signatureProduct={signatureProduct}
        className="mt-8 [#section-faq+&]:mt-4 lg:hidden"
      />}
    </>
  );
}
