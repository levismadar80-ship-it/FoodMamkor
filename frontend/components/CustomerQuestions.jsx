// @ts-check
"use client";

/**
 * Module:   CustomerQuestions
 * Purpose:  «שאלות שלקוחות שואלים» — the questions customers usually ask
 *           a business of this category, grouped by topic, with «X מתוך Y»
 *           for the card and for each topic. Every question the page does not
 *           answer yet shows why the answer helps, opens the owner assistant
 *           to answer it, and links to the field for writing it yourself.
 * Does NOT: decide which questions are missing — the server does
 *           (backend/app/services/customer_questions.py) and sends the ids as
 *           `customer_questions_missing` on /producers/me.
 * States:   0 missing → renders nothing. 1 or more → every missing one, under
 *           its topic; a topic with nothing missing shows only its count.
 *           Every question has «לא רלוונטי לעסק שלנו» in its ⋮ menu; the choice is
 *           kept on the server (hooks/useDismissedHints.js) with «ביטול» right
 *           after, and the card's own «להחזיר את מה שהסתרתם» brings it back.
 *           One open question shows its hint, its line and its two actions;
 *           the others are a row with the question and a caret. «לנסח תשובה
 *           עם העוזרת» and «לכתוב את התשובה בעצמכם» are said once on the
 *           screen, not under every row (MEH-4451, e2e 68-repeated-copy).
 * History:  MEH-4463, 08/12/2026. 15/12: also its own card for a live,
 *           complete business, which never sees the checklist it sits in;
 *           and the Google details line (producer/GoogleDetailsCheck.jsx).
 *           Upgrades 15/12/2026 (Sapir 8-9/12, after
 *           Booking's property page score and check.mole-ai): «X מתוך Y» not a
 *           percentage, a line on what each answer gets the business with no
 *           promised numbers, filter questions first, topics with a count, and
 *           the owner assistant as the way to answer.
 */

import { Link } from "@/i18n/navigation";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { trackEvent } from "@/lib/analytics";
import { CaretDown, CaretLeft, CaretUp, Check, Sparkle } from "@phosphor-icons/react";
import DismissHintMenu from "@/components/DismissHintMenu";
import DismissHintNotice from "@/components/DismissHintNotice";
import Heading from "@/components/ui/Heading";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import { openOwnerAssistant } from "@/lib/owner-page-updated";
import GoogleDetailsCheck from "@/components/producer/GoogleDetailsCheck";

const EDIT_HUB = "/producer/dashboard/edit";

/** Topics in importance order: the filter questions first (the server sends
 *  each list in that order too, services/customer_questions.py). */
export const QUESTION_TOPICS = [
  { id: "filters", questions: ["kosher", "allergens", "vegan"] },
  { id: "when", questions: ["delivery_day", "pickup_day"] },
  { id: "price", questions: ["prices", "delivery_fee", "payment"] },
  { id: "product", questions: ["ingredients", "storage"] },
];

/** Where each question is answered (anchors in lib/dashboard-edit-anchors.js). */
export const QUESTION_HREF = {
  kosher: `${EDIT_HUB}#kashrut`,
  prices: `${EDIT_HUB}#profile-products`,
  delivery_fee: `${EDIT_HUB}#delivery`,
  // 22/12: a day per city sits in the delivery card, a pickup point's days in
  // its location form (PickupScheduleField.jsx).
  delivery_day: `${EDIT_HUB}#delivery`,
  pickup_day: `${EDIT_HUB}#locations`,
  payment: `${EDIT_HUB}#payment-info`,
  allergens: `${EDIT_HUB}#profile-products`,
  // A product marked vegan or vegetarian is what puts the business in the
  // site's filter, so the link goes to the products (20/12).
  vegan: `${EDIT_HUB}#profile-products`,
  ingredients: `${EDIT_HUB}#profile-products`,
  storage: `${EDIT_HUB}#profile-products`,
};

/** Optional reasons after «לא רלוונטי» — one tap, no typing (MEH-4463). */
const NOT_RELEVANT_REASONS = ["dont_have", "not_asked", "already_answered"];

const known = (/** @type {string} */ id) => Object.hasOwn(QUESTION_HREF, id);

/**
 * The questions asked of this business and the ones its page does not answer.
 * An older server sends no asked list: count only what is missing then.
 * @param {ReturnType<typeof import("@/hooks/useDismissedHints").default>} dh
 */
function questionLists(dh) {
  const missing = dh.missingQuestions.filter(known);
  return { missing, asked: dh.askedQuestions?.length ? dh.askedQuestions.filter(known) : missing };
}

/** @param {string[]} ids @param {string[]} missing */
const answeredCount = (ids, missing) => ids.filter((id) => !missing.includes(id)).length;

/**
 * «X מתוך Y» for the whole card; null with nothing to count.
 * @param {Parameters<typeof questionLists>[0]} dh
 */
export function questionsProgress(dh) {
  const { missing, asked } = questionLists(dh);
  return asked.length > 0 ? { done: answeredCount(asked, missing), total: asked.length } : null;
}

/**
 * @param {{ producer: any, dh: ReturnType<typeof import("@/hooks/useDismissedHints").default>, standalone?: boolean }} props
 *   `standalone`: inside the card of its own on a live, complete business's
 *   dashboard (producer/CustomerQuestionsCard.jsx) — no top rule, and the
 *   card's row already says the title and the progress.
 */
export default function CustomerQuestions({ producer, dh, standalone = false }) {
  const t = useTranslations("dashboard.producer.questions");
  // The question the owner opened; none picked → the first one listed.
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  // The business page's «שאלות נפוצות» already asks «איך משלמים?» — one key.
  const tChips = useTranslations("whatsapp.question_chips");
  const question = (/** @type {string} */ id) => (id === "payment" ? tChips("payment_q") : t(`items.${id}.q`));
  // The question whose reason was already given, so the reason row closes.
  const [reasonGiven, setReasonGiven] = useState(/** @type {string | null} */ (null));
  if (!producer) return null;

  const justHidden = dh.lastHidden?.startsWith("question:") ? dh.lastHidden : null;
  const { missing, asked } = questionLists(dh);
  // Nothing open: only a Google difference, if there is one (MEH-4463, 15/12).
  if (missing.length === 0 && !justHidden) {
    return <GoogleDetailsCheck producer={producer} quiet className={standalone ? "" : "mt-6 border-t border-border pt-5"} />;
  }
  const progress = questionsProgress(dh);
  // The open questions in the order they are listed; one of them is expanded.
  const listed = QUESTION_TOPICS.flatMap((topic) => asked.filter((id) => topic.questions.includes(id) && missing.includes(id)));
  // A lone question has no toggle, so keep its actions visible. With a
  // choice of questions, "" still means the owner explicitly closed the row.
  const active = listed.length === 1 ? listed[0] : picked === "" ? null : picked && listed.includes(picked) ? picked : listed[0];

  const body = (
    <>
      <p className="text-sm text-fg-muted mt-1">{t("sub")}</p>
      {justHidden && (
        <DismissHintNotice text={t("hidden")} onUndo={dh.undo} testId="customer-question-hidden" />
      )}
      {justHidden && reasonGiven !== justHidden && (
        <ReasonRow t={t} question={justHidden} onGiven={() => setReasonGiven(justHidden)} />
      )}
      {QUESTION_TOPICS.map((topic) => {
        const inTopic = asked.filter((id) => topic.questions.includes(id));
        if (inTopic.length === 0) return null;
        const open = inTopic.filter((id) => missing.includes(id));
        // The answered ones are listed too, so «2 מתוך 3» above one open
        // question does not read as two lost ones (cold read, 15/12).
        const answered = inTopic.filter((id) => !missing.includes(id));
        return (
          <div key={topic.id} className="mt-4" data-testid={`customer-questions-topic-${topic.id}`}>
            <p className="flex items-baseline justify-between gap-2 text-sm font-semibold text-text">
              <span>{t(`topics.${topic.id}`)}</span>
              <span className="text-xs font-normal text-fg-muted">{t("topic_count", { done: answeredCount(inTopic, missing), total: inTopic.length })}</span>
            </p>
            {open.length > 0 && (
              <ul className="mt-2 space-y-4">
                {open.map((id) => (
                  <QuestionRow
                    key={id}
                    id={id}
                    t={t}
                    question={question(id)}
                    expanded={id === active}
                    onToggle={listed.length > 1 ? () => setPicked(id === active ? "" : id) : null}
                    onDismiss={() => dh.hide(`question:${id}`)}
                  />
                ))}
              </ul>
            )}
            {answered.length > 0 && (
              <ul className="mt-2 space-y-1" aria-label={t("answered_aria")}>
                {answered.map((id) => (
                  <li key={id} data-testid={`customer-question-answered-${id}`} className="flex items-center gap-1.5 text-xs text-fg-muted">
                    <Check size={14} aria-hidden="true" className="shrink-0 text-primary" />
                    {question(id)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {/* MEH-4463 (15/12): the details customers see on Google, checked by itself. */}
      <GoogleDetailsCheck producer={producer} exceptDifference />
    </>
  );
  // On its own the caller's FoldCard holds the title and the open state.
  if (standalone) {
    return (
      <section data-testid="customer-questions" aria-labelledby="customer-questions-title">
        {body}
      </section>
    );
  }
  // Inside the setup checklist: one row until tapped, like that card.
  return (
    <section
      className="mt-6 border-t border-border pt-3"
      data-testid="customer-questions"
      aria-labelledby="customer-questions-title"
    >
      <details className="group/questions">
        <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-3 rounded focus-ring [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <Heading level={3} size={4} id="customer-questions-title">
              {t("title")}
            </Heading>
            {progress && (
              <span className="block text-sm text-fg-muted" data-testid="customer-questions-progress">
                {t("progress", progress)}
              </span>
            )}
          </span>
          <CaretDown
            size={18}
            aria-hidden="true"
            className="shrink-0 text-primary transition-transform group-open/questions:rotate-180 motion-reduce:transition-none"
          />
        </summary>
        {body}
      </details>
      {/* A difference from Google is said in the open, never inside the closed row. */}
      <GoogleDetailsCheck producer={producer} quiet className="mt-2" />
    </section>
  );
}

/**
 * One unanswered question. Expanded: what is missing, what the answer gets
 * the business, the assistant (the default way, Sapir 8/12), and the field.
 * Not expanded: the question and a caret to open it. With one open question
 * there is nothing to choose, so it has no caret (`onToggle` null).
 * @param {{ id: string, t: (k: string) => string, question: string, expanded: boolean, onToggle: (() => void) | null, onDismiss: () => void }} props
 */
function QuestionRow({ id, t, question, expanded, onToggle, onDismiss }) {
  const Caret = expanded ? CaretUp : CaretDown;
  return (
    <li data-testid={`customer-question-${id}`} className="flex items-start gap-2">
      <span className="flex flex-1 flex-col gap-1">
        {onToggle ? (
          <Pressable
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={expanded ? `customer-question-body-${id}` : undefined}
            className="flex min-h-touch w-full items-center justify-between gap-2 text-start text-sm font-medium text-text focus-ring rounded"
          >
            <span>{question}</span>
            <Caret size={14} aria-hidden="true" className="shrink-0 text-fg-muted" />
          </Pressable>
        ) : (
          <span className="text-sm font-medium text-text">{question}</span>
        )}
        {expanded && (
          <span id={`customer-question-body-${id}`} className="flex flex-col gap-1">
            <span className="text-xs text-fg-muted">{t(`items.${id}.hint`)}</span>
            <span className="text-xs text-text">{t(`why.${id}`)}</span>
            <span className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
              <Button variant="outlined" size="sm" leadingIcon={<Sparkle size={16} aria-hidden="true" />} onClick={() => openOwnerAssistant(`q_${id}`)}>
                {t("ask_assistant")}
              </Button>
              <Link
                href={QUESTION_HREF[id]}
                className="inline-flex w-fit items-center gap-1 min-h-touch text-sm text-primary font-medium focus-ring rounded"
              >
                {t("answer")}
                <CaretLeft size={14} aria-hidden="true" className="shrink-0 ltr:rotate-180" />
              </Link>
            </span>
          </span>
        )}
      </span>
      <DismissHintMenu item={question} onDismiss={onDismiss} testId={`customer-question-dismiss-${id}`} />
    </li>
  );
}

/**
 * Optional one-tap reason after «לא רלוונטי»: statistics only, to refine the
 * question list; ignoring it costs nothing.
 * @param {{ t: (k: string) => string, question: string, onGiven: () => void }} props
 */
function ReasonRow({ t, question, onGiven }) {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fg-muted" data-testid="customer-question-reasons">
      <span>{t("reason_ask")}</span>
      {NOT_RELEVANT_REASONS.map((reason) => (
        <Button
          key={reason}
          variant="outlined"
          size="sm"
          onClick={() => {
            trackEvent("customer_question_not_relevant", { question: question.slice("question:".length), reason });
            onGiven();
          }}
        >
          {t(`reasons.${reason}`)}
        </Button>
      ))}
    </div>
  );
}
