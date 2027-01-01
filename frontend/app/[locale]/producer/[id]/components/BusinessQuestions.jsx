// @ts-check
"use client";

/**
 * Module:   BusinessQuestions
 * Purpose:  The business page's one question block, right after «מוצרים»:
 *           «שאלות נפוצות», with the AI assistant as the last row of its box.
 * Does NOT: answer questions or open the chat itself — WhatsAppQuestionChips
 *           and BusinessChatPrompt do, each behind its own gate.
 * History:  MEH-4410 (creation, Sapir 07/12); one box instead of two (26/12).
 */

import WhatsAppQuestionChips from "@/components/WhatsAppQuestionChips";
import BusinessChatPrompt from "./BusinessChatPrompt";

/**
 * BusinessQuestions — the business page's one question block (MEH-4410).
 *
 * «שאלות נפוצות» (the answers the page already holds) and the AI assistant,
 * in one place right after «מוצרים». Sapir 07/12
 * (decision card): until then the assistant sat after «מוצרים» (Sapir 20/11,
 * PR #4945) and «שאלות נפוצות» far below it under «משלוחים» (MEH-3460), two
 * question blocks apart, the FAQ often holding one question. Google Maps
 * folded its Business Profile Q&A into the «Ask» (Gemini) entry; Amazon asks
 * Rufus from the product page itself.
 *
 * Until 26/12 they were two parts that looked unrelated: loose green pills,
 * then a white box (Sapir: «איך לעשות את שניהם בצורה יותר חכמה ויפה»).
 *
 * Both children gate themselves, so the four cells hold with no logic here:
 * FAQ + assistant → heading, then one box: the questions, the assistant last;
 * assistant only → its own box with no FAQ heading; FAQ only (preview, not
 * approved) → the questions' box; neither → nothing.
 *
 * Sapir 16/12 (card): at lg+ the assistant box sits in the side column
 * (AssistantSidebar), so this copy is the phone/tablet one.
 *
 * @param {{ producer: any, signatureProduct?: any, workshopsOnly?: boolean }} props
 */
export default function BusinessQuestions({ producer, signatureProduct = null, workshopsOnly = false }) {
  const assistant = { producer, signatureProduct };
  return (
    <WhatsAppQuestionChips
      producer={producer}
      workshopsOnly={workshopsOnly}
      lastRow={<BusinessChatPrompt {...assistant} inList className="lg:hidden" />}
      whenEmpty={<BusinessChatPrompt {...assistant} className="assistant-only mt-8 lg:hidden" />}
    />
  );
}
