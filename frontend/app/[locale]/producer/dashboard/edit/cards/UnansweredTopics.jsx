"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/UnansweredTopics
 * Purpose:  «נושאים שהעוזרת לא ידעה לענות עליהם» — the topics customers asked
 *           the site's assistant about this business and got no answer, how many
 *           times, and a button that opens the answer form on that topic.
 * Touches:  PUT /producers/me/dismissed-hints, through useDismissedHints.
 * Does NOT: hold the form or the saved questions (FaqCard.jsx, around it), and
 *           never shows what a customer wrote: the server keeps the topic only.
 * Related:  backend/app/services/unanswered_topics.py (the closed list; its keys
 *           are the keys of `faq.topics` and `faq.topic_questions` in messages) ·
 *           components/DismissHintMenu.jsx · components/DismissHintNotice.jsx.
 * History:  MEH-3506 (creation).
 *
 * States: 0 topics (nothing is drawn) · 1 / many (rows, most asked first) ·
 * hidden just now (the notice with «ביטול», also when it was the last row) ·
 * the question list is full (rows without the button).
 */

import { useTranslations } from "next-intl";
import DismissHintMenu from "@/components/DismissHintMenu";
import DismissHintNotice from "@/components/DismissHintNotice";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import useDismissedHints from "@/hooks/useDismissedHints";

const HINT = "chat_topic:";

/**
 * @param {{
 *   profile: any,
 *   canAnswer: boolean,
 *   locked: boolean,
 *   answering: string | null,
 *   onAnswer: (topic: string) => void,
 * }} props
 *   canAnswer — false when she already has the most questions allowed.
 *   locked — a form below holds unsaved text that opening another would lose.
 *   answering — the topic whose form is open now.
 */
export default function UnansweredTopics({ profile, canAnswer, locked, answering, onAnswer }) {
  const t = useTranslations("dashboard.producer.faq");
  const tSave = useTranslations("settings.profile");
  const dh = useDismissedHints(profile);

  /** @type {{ topic: string, asked: number }[]} */
  const sent = Array.isArray(profile?.unanswered_topics) ? profile.unanswered_topics : [];
  // A topic this version has no words for (a newer server) is skipped.
  const topics = sent.filter(({ topic }) => t.has(`topics.${topic}`) && !dh.isDismissed(HINT + topic));
  const justHidden = Boolean(dh.lastHidden);
  if (topics.length === 0 && !justHidden) return null;

  return (
    <section className="mb-4 rounded-md border border-border bg-background-alt px-3 py-2.5" data-testid="unanswered-topics" aria-labelledby="unanswered-topics-title">
      <Heading level={4} size={4} id="unanswered-topics-title">{t("unanswered_title")}</Heading>
      <p className="text-xs text-fg-muted mt-1">{t("unanswered_intro")}</p>
      {topics.length > 0 && (
        <ul className="mt-2 divide-y divide-border">
          {topics.map(({ topic, asked }) => {
            const name = t(`topics.${topic}`);
            return (
              <li key={topic} className="flex items-center gap-2 py-1" data-testid={`unanswered-topic-${topic}`}>
                <div className="min-w-0 flex-1 py-1">
                  <p className="text-sm font-medium break-words">{name}</p>
                  <p className="text-xs text-fg-muted">{t("asked_times", { count: asked })}</p>
                </div>
                {canAnswer && (
                  <Pressable
                    tapArea
                    onClick={() => onAnswer(topic)}
                    disabled={locked || answering === topic}
                    data-focus={`topic-${topic}`}
                    aria-label={t("answer_topic_aria", { topic: name })}
                    className="shrink-0 text-sm text-primary underline underline-offset-2 min-h-touch disabled:opacity-50 disabled:cursor-not-allowed"
                    data-testid="unanswered-answer"
                  >
                    {t("answer_topic")}
                  </Pressable>
                )}
                <DismissHintMenu item={name} onDismiss={() => dh.hide(HINT + topic)} testId="unanswered-menu" />
              </li>
            );
          })}
        </ul>
      )}
      {justHidden && <DismissHintNotice text={t("topic_hidden")} onUndo={dh.undo} testId="unanswered-hidden" />}
      {dh.failed && (
        <InlineMessage size="xs" className="mt-2">{tSave("save_error_fallback")}</InlineMessage>
      )}
    </section>
  );
}
