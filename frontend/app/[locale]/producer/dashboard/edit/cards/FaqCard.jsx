"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/FaqCard
 * Purpose:  «שאלות ותשובות» — the owner writes up to 10 questions with her own
 *           answers, edits and deletes them. They show on her page under
 *           «שאלות נפוצות», and the site's assistant answers from them.
 * Touches:  POST /producers/me/faqs, PUT and DELETE /producers/me/faqs/{id};
 *           POST /producers/me/faqs/check (FaqConflict.jsx) ·
 *           POST /producers/me/writing-help (WritingHelp.jsx).
 * Does NOT: load the list (it comes with /producers/me, held by the page),
 *           moderate (the server does; a rejected text comes back as a 422
 *           message shown here), or hold the WhatsApp questions, which have no
 *           answer on the page (CustomQuestionsCard.jsx, the card around it).
 * Related:  ./CustomQuestionsCard.jsx (renders this as its child) · lib/resolved-questions.js
 *           ownerFaqs · backend/app/routers/producer_faqs.py · backend/app/limits.py MAX_FAQS.
 * History:  MEH-3506 (creation) · ready topics above a new question (ReadyQuestions.jsx)
 *           · a line under an answer that contradicts the page (FaqConflict.jsx)
 *           · a question over the list on those not gone over for half a year,
 *           with a button in each (FaqStale.jsx)
 *           · questions brought from her own website (FaqFromSite.jsx).
 *
 * States: 0 questions (the form is open, there is nothing to cancel) · 1 / many
 * (the list, the form behind «הוספת שאלה») · 10 (the full note replaces the
 * add button, edit still works), each with or without topics the assistant
 * could not answer above it (UnansweredTopics.jsx) — each row shown, being edited, or asking
 * before a delete.
 */

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Warning } from "@phosphor-icons/react";
import api from "@/lib/api";
import { createOnce } from "@/lib/create-once";
import { detailToMessage } from "@/lib/errors";
import { ownerFaqs } from "@/lib/resolved-questions";
import { useMissingFields } from "@/lib/use-missing-fields";
import { serverTextLimit } from "@/lib/server-text-limit";
import { useFocusWhenLost } from "@/lib/use-focus-when-lost";
import { withSeen } from "@/lib/use-seen";
import SHARED from "@/lib/server-constants.json";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import Pressable from "@/components/ui/Pressable";
import Textarea from "@/components/ui/Textarea";
import WritingHelp from "@/components/dashboard/WritingHelp";
import FaqConflict, { useFaqConflicts } from "./FaqConflict";
import FaqFromSite from "./FaqFromSite";
import FaqStale from "./FaqStale";
import ReadyQuestions from "./ReadyQuestions";
import UnansweredTopics from "./UnansweredTopics";

const NEW = "new";

/** @typedef {{ id: string, question: string, answer: string }} Faq */
/** @typedef {import("./FaqFromSite").SiteFaq} SiteFaq */

/** The server's own message for a failed call, else the given fallback. */
const messageOf = (/** @type {any} */ error, /** @type {string} */ fallback) =>
  detailToMessage(error?.response?.data?.detail) || fallback;

/**
 * One form for a new question and for an edit: the caller remounts it by key.
 * `topic`: opened from a topic the assistant could not answer. The question
 * comes written, ready to change, and the cursor lands on the answer.
 * `site`: a question and answer from her own website, both written already.
 *
 * @param {{
 *   faq: Faq | null,
 *   topic?: string | null,
 *   site?: SiteFaq | null,
 *   focusOnOpen: boolean,
 *   onSaved: (row: Faq) => void,
 *   onCancel: (() => void) | null,
 *   onDirty: (dirty: boolean) => void,
 * }} props
 */
function FaqForm({ faq, topic = null, site = null, focusOnOpen, onSaved, onCancel, onDirty }) {
  const t = useTranslations("dashboard.producer.faq");
  const tPosts = useTranslations("producer.posts");
  const tCancel = useTranslations("experiences.new"); // the shared «ביטול», as PostsCard does
  const startQuestion = faq?.question ?? (topic ? t(`topic_questions.${topic}`) : "");
  const [question, setQuestion] = useState(site?.question ?? startQuestion);
  const [answer, setAnswer] = useState(faq?.answer ?? site?.answer ?? "");
  const [choosing, setChoosing] = useState(false); // a suggestion waits for a choice
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const boxRef = useRef(/** @type {HTMLFormElement | null} */ (null));
  const questionId = useId();
  const answerId = useId();
  const tMissing = useTranslations("forms.missing");

  const dirty = question !== startQuestion || answer !== (faq?.answer ?? "");
  useEffect(() => {
    // An edited suggestion is unsaved text too.
    onDirty(dirty || choosing);
    return () => onDirty(false);
  }, [dirty, choosing, onDirty]);

  // Opened by a tap: the cursor lands where she is about to write. Not on the
  // first form of an empty list, which is there without a tap.
  useEffect(() => {
    const field = boxRef.current?.querySelector(topic || site ? "textarea" : "input");
    if (focusOnOpen && field instanceof HTMLElement) field.focus();
  }, [focusOnOpen, topic, site]);

  // Off only when there is nothing to save yet, or a suggestion waits for a
  // choice. An empty field does not turn it off: the press says what is missing.
  const locked = choosing || (!!faq && !dirty);
  const missing = useMissingFields([
    { id: questionId, problem: !question.trim() && tMissing("faq_question") },
    { id: answerId, problem: !answer.trim() && tMissing("faq_answer") },
  ]);

  const save = async (/** @type {import("react").FormEvent} */ e) => {
    e.preventDefault();
    if (locked || saving || missing.stop()) return;
    setError("");
    setSaving(true);
    try {
      const body = { question: question.trim(), answer: answer.trim() };
      const added = topic ? { ...body, topic } : body;
      const res = faq
        ? await api.put(`/producers/me/faqs/${faq.id}`, withSeen(body, faq))
        : await createOnce("faq", added, (once) => api.post("/producers/me/faqs", added, once));
      onSaved(res.data);
    } catch (error_) {
      setError(messageOf(error_, t("save_error")));
      setSaving(false);
    }
  };

  return (
    <form ref={boxRef} onSubmit={save} className="space-y-3" data-testid="faq-form">
      <Input
        id={questionId}
        error={missing.of(questionId)}
        size="sm"
        label={t("question_label")}
        value={question}
        {...serverTextLimit(SHARED.faq_question_max)}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder={t("question_placeholder")}
        data-testid="faq-question"
        data-focus="question"
      />
        <Textarea
          id={answerId}
          error={missing.of(answerId)}
          counter={false}
          size="sm"
          label={t("answer_label")}
          rows={3}
          value={answer}
          {...serverTextLimit(SHARED.faq_answer_max)}
          onChange={(e) => setAnswer(e.target.value)}
          placeholder={t("answer_placeholder")}
          helperText={tPosts("counter", { count: Array.from(answer).length, max: SHARED.faq_answer_max })}
          data-testid="faq-answer"
        />
      <WritingHelp kind="faq" text={answer} question={question} fieldId={answerId} maxLength={SHARED.faq_answer_max} onUse={setAnswer} onOpenChange={setChoosing} />
      {site?.shortened && (
        <InlineMessage tone="info" size="xs" data-testid="faq-site-shortened">{t("from_site_shortened")}</InlineMessage>
      )}
      {error && (
        <InlineMessage size="xs" className="flex items-start gap-1.5" data-testid="faq-error">
          <Warning size={16} weight="fill" aria-hidden="true" className="shrink-0 mt-px" />
          {error}
        </InlineMessage>
      )}
      <ActionRow>
        <Button type="submit" size="sm" loading={saving} disabled={locked} data-testid="faq-save">
          {t("save_cta")}
        </Button>
        {onCancel && (
          <Button type="button" variant="outlined" size="sm" onClick={onCancel} disabled={saving} data-testid="faq-cancel">
            {tCancel("cancel")}
          </Button>
        )}
      </ActionRow>
    </form>
  );
}

/**
 * One saved question: its text, and edit / delete, which asks once.
 *
 * `locked`: another form here holds unsaved text, and opening this one would
 * close it and lose what she wrote. `action`: a button after «מחיקה», so both links stay in line in every row.
 *
 * @param {{ faq: Faq, locked: boolean, onEdit: () => void, onDeleted: () => void, action?: import("react").ReactNode, children?: import("react").ReactNode }} props
 */
function OwnerFaqRow({ faq, locked, onEdit, onDeleted, action = null, children = null }) {
  const t = useTranslations("dashboard.producer.faq");
  const tEvents = useTranslations("dashboard.producer.manage_events");
  const tCancel = useTranslations("experiences.new"); // the shared «ביטול», as PostsCard does
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const boxRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const focusNext = useFocusWhenLost(boxRef);
  const ask = (/** @type {boolean} */ on) => {
    setAsking(on);
    focusNext(on ? "cancel" : "delete");
  };

  const remove = async () => {
    setError("");
    setDeleting(true);
    try {
      await api.delete(`/producers/me/faqs/${faq.id}`);
      onDeleted();
    } catch (error_) {
      // Deleted already, on another device: the row is stale, drop it.
      if (/** @type {any} */ (error_)?.response?.status === 404) onDeleted();
      else {
        setError(messageOf(error_, t("delete_error")));
        setDeleting(false);
      }
    }
  };

  return (
    <div ref={boxRef}>
      <p className="text-sm font-medium break-words">{faq.question}</p>
      <p className="text-sm text-fg-muted whitespace-pre-line break-words mt-0.5">{faq.answer}</p>
      {children}
      {error && <InlineMessage size="xs" className="mt-1">{error}</InlineMessage>}
      {asking ? (
        <ActionRow className="mt-2">
          <Button variant="danger" size="sm" onClick={remove} loading={deleting} data-testid="faq-delete-confirm">
            {t("delete_confirm_cta")}
          </Button>
          <Button variant="outlined" size="sm" onClick={() => ask(false)} disabled={deleting} data-focus="cancel">
            {tCancel("cancel")}
          </Button>
        </ActionRow>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4">
          <Pressable
            tapArea
            onClick={onEdit}
            disabled={locked}
            data-focus={`edit-${faq.id}`}
            aria-label={t("edit_aria", { question: faq.question })}
            className="text-xs text-primary text-link min-h-touch disabled:opacity-50 disabled:cursor-not-allowed"
            data-testid="faq-edit"
          >
            {tEvents("action_edit")}
          </Pressable>
          <Pressable
            tapArea
            onClick={() => ask(true)}
            data-focus="delete"
            aria-label={t("delete_aria", { question: faq.question })}
            className="text-xs text-fg-muted hover:text-text text-link min-h-touch"
            data-testid="faq-delete"
          >
            {tEvents("action_delete")}
          </Pressable>
          {action}
        </div>
      )}
    </div>
  );
}

/**
 * @param {{
 *   profile: any,
 *   onChange: (update: (faqs: Faq[]) => Faq[]) => void,
 *   onTopicAnswered?: (topic: string) => void,
 *   onStillRight?: (id: string) => void,
 *   reportDirty?: (key: string, dirty: boolean) => void,
 *   active?: boolean,
 * }} props
 *   active — the accordion card around it is open.
 */
export function FaqCard({ profile, onChange, onTopicAnswered = () => {}, onStillRight = () => {}, reportDirty = () => {}, active = false }) {
  const t = useTranslations("dashboard.producer.faq");
  const faqs = ownerFaqs(profile);
  const conflicts = useFaqConflicts(active, faqs.length > 0);
  /** @type {string[]} */
  const stale = Array.isArray(profile?.stale_faq_ids) ? profile.stale_faq_ids : [];
  // null = no form asked for; NEW = a new question; else the id being edited.
  const [editing, setEditing] = useState(/** @type {string | null} */ (null));
  // The topic a new question answers, when it was opened from one.
  const [topic, setTopic] = useState(/** @type {string | null} */ (null));
  // The row from her website a new question was opened from, and those saved.
  const [site, setSite] = useState(/** @type {SiteFaq | null} */ (null));
  const [taken, setTaken] = useState(/** @type {SiteFaq[]} */ ([]));
  const [saved, setSaved] = useState(false);
  // Which of the forms holds unsaved text (one form is open at a time).
  const [dirty, setDirty] = useState(false);
  const cardRef = useRef(/** @type {HTMLElement | null} */ (null));
  const focusNext = useFocusWhenLost(cardRef);

  useEffect(() => {
    reportDirty("faq", dirty);
    return () => reportDirty("faq", false);
  }, [dirty, reportDirty]);

  // A contradiction with the page wins over «is it still right?».
  const asksStale = (/** @type {string} */ id) => stale.includes(id) && !conflicts.subjectOf(id) && editing !== id;
  const staleCount = faqs.filter((faq) => asksStale(faq.id)).length;
  const empty = faqs.length === 0;
  const full = faqs.length >= SHARED.max_faqs;
  const adding = !full && (editing === NEW || empty);

  const open = (/** @type {string} */ id, /** @type {string | null} */ onTopic = null, /** @type {SiteFaq | null} */ fromSite = null) => {
    setSaved(false);
    setTopic(onTopic);
    setSite(fromSite);
    setEditing(id);
  };
  // dirty goes off here, not with the form's unmount: a locked «עריכה» cannot take the focus.
  const close = () => {
    setDirty(false);
    if (editing) focusNext(topic ? `topic-${topic}` : `edit-${editing}`, "add", "question");
    setTopic(null);
    setSite(null);
    setEditing(null);
  };
  // An update of the list as it is now: another row may have been saved or
  // deleted while this request ran.
  const onSaved = (/** @type {Faq} */ row) => {
    onChange((now) => (now.some((f) => f.id === row.id) ? now.map((f) => (f.id === row.id ? row : f)) : [...now, row]));
    if (topic) onTopicAnswered(topic);
    if (site) setTaken((now) => [...now, site]);
    close();
    focusNext(`edit-${row.id}`);
    setSaved(true);
    conflicts.saved(row.id);
    onStillRight(row.id); // saved now, so it is no longer old
  };

  return (
    <section ref={cardRef} id="faq" className="mb-6 scroll-mt-32" data-testid="faq-card">
      <Heading level={3} size={4} className="mb-1">{t("heading")}</Heading>
      <p className="text-xs text-fg-muted mb-3">{t("intro", { max: SHARED.max_faqs })}</p>

      <UnansweredTopics
        profile={profile}
        canAnswer={!full}
        locked={dirty}
        answering={topic}
        onAnswer={(/** @type {string} */ key) => open(NEW, key)}
      />

      {staleCount > 0 && (
        <InlineMessage tone="info" size="xs" className="mb-3" data-testid="faq-stale-note">{t("stale", { count: staleCount })}</InlineMessage>
      )}
      {!empty && (
        <ul className="divide-y divide-border border-y border-border mb-3" data-testid="faq-list">
          {faqs.map((faq) => (
            <li key={faq.id} className="pt-3 pb-1" data-testid="faq-item">
              {editing === faq.id ? (
                <div className="pb-2">
                  <FaqForm faq={faq} focusOnOpen onSaved={onSaved} onCancel={close} onDirty={setDirty} />
                </div>
              ) : (
                <OwnerFaqRow
                  faq={faq}
                  locked={dirty}
                  action={asksStale(faq.id) && (
                    <FaqStale
                      faq={faq}
                      onConfirmed={() => {
                        onStillRight(faq.id);
                        focusNext(`edit-${faq.id}`);
                      }}
                    />
                  )}
                  onEdit={() => open(faq.id)}
                  onDeleted={() => {
                    setSaved(false);
                    onChange((now) => now.filter((f) => f.id !== faq.id));
                    focusNext("add", "question");
                  }}
                >
                  {conflicts.subjectOf(faq.id) && (
                    <FaqConflict subject={conflicts.subjectOf(faq.id)} onClose={() => conflicts.close(faq.id)} />
                  )}
                </OwnerFaqRow>
              )}
            </li>
          ))}
        </ul>
      )}

      {saved && (
        <InlineMessage tone="success" size="xs" className="mb-3" data-testid="faq-saved">
          {t("saved")}
        </InlineMessage>
      )}

      {!full && profile?.website && (
        <FaqFromSite taken={taken} locked={dirty} onPick={(row) => open(NEW, null, row)} />
      )}
      {adding && (
        <ReadyQuestions profile={profile} picked={topic} locked={dirty} onPick={(topicKey) => open(NEW, topicKey)} />
      )}
      {adding && (
        <FaqForm
          key={site?.question ?? topic ?? NEW}
          faq={null}
          topic={topic}
          site={site}
          focusOnOpen={!empty || topic !== null || site !== null}
          onSaved={onSaved}
          onCancel={empty && !topic && !site ? null : close}
          onDirty={setDirty}
        />
      )}
      {!adding && !full && (
        <Button variant="outlined" size="sm" onClick={() => open(NEW)} disabled={editing !== null} data-testid="faq-add" data-focus="add">
          <Plus size={16} weight="bold" aria-hidden="true" />
          {t("add_cta")}
        </Button>
      )}
      {full && (
        <InlineMessage tone="info" size="xs" data-testid="faq-full">
          {t("cap_reached", { max: SHARED.max_faqs })}
        </InlineMessage>
      )}
    </section>
  );
}
