"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/ReadyQuestions
 * Purpose:  A few ready topics above an empty new-question form: a tap writes
 *           the question, and the owner writes only the answer.
 * Does NOT: save anything or hold the form (FaqCard.jsx, around it), and does
 *           not repeat a topic from UnansweredTopics.jsx, one she hid there, or
 *           a question she already answered.
 * Related:  the words are the topic lists of messages (`faq.topics`,
 *           `faq.topic_questions`), the same as UnansweredTopics.jsx.
 * History:  MEH-3506 (creation, Sapir 23/12).
 *
 * States: 0 topics left (nothing is drawn) · 1 / up to 4 · one picked (pressed;
 * a second tap clears it) · the form holds unsaved text (the chips wait, so a
 * tap cannot wipe what she wrote).
 */

import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { CHIP, CHIP_OFF, CHIP_ON } from "@/components/ui/ToggleChips";
import { answeredByOwner } from "@/lib/resolved-questions";

const SHOWN = 4;

// Most useful to most businesses first. `any`: also for a business that lists
// no products, such as a workshop host.
const READY = [
  { topic: "event_orders" },
  { topic: "raw_materials" },
  { topic: "how_made" },
  { topic: "visits", any: true },
  { topic: "parking", any: true },
  { topic: "freezing_serving" },
  { topic: "custom_orders" },
  { topic: "gift_wrap" },
  { topic: "order_changes", any: true },
  { topic: "business_sales" },
];

/**
 * @param {{ profile: any, picked: string | null, locked: boolean, onPick: (topic: string | null) => void }} props
 */
export default function ReadyQuestions({ profile, picked, locked, onPick }) {
  const t = useTranslations("dashboard.producer.faq");
  const answered = answeredByOwner(profile);
  const taken = new Set([
    ...(profile?.unanswered_topics || []).map((/** @type {{ topic: string }} */ row) => row.topic),
    ...(profile?.dismissed_hints || []).map((/** @type {string} */ key) => key.replace(/^chat_topic:/, "")),
  ]);
  const sells = (profile?.products || []).length > 0;
  const topics = READY.filter(
    ({ topic, any }) => (any || sells) && !taken.has(topic) && !answered(t(`topic_questions.${topic}`)),
  ).slice(0, SHOWN);
  if (topics.length === 0) return null;

  return (
    <div className="mb-3" data-testid="faq-ready">
      <p id="faq-ready-label" className="text-xs text-fg-muted mb-2">{t("ready_label")}</p>
      <div role="group" aria-labelledby="faq-ready-label" className="flex flex-wrap gap-2">
        {topics.map(({ topic }) => {
          const on = picked === topic;
          return (
            <Pressable
              key={topic}
              aria-pressed={on}
              disabled={locked}
              onClick={() => onPick(on ? null : topic)}
              className={`${CHIP} ${on ? CHIP_ON : CHIP_OFF} disabled:opacity-50 disabled:cursor-not-allowed`}
              data-testid={`faq-ready-${topic}`}
            >
              {t(`topics.${topic}`)}
            </Pressable>
          );
        })}
      </div>
    </div>
  );
}
