// @ts-check
/**
 * Module:   resolved-questions
 * Purpose:  Resolve WHICH ready-made questions a producer's public page shows
 *           right now, and how each one is served (answered in-page vs opens a
 *           channel). The dashboard's questions card renders this so an owner
 *           sees her real page instead of five empty inputs (MEH-2155).
 * Touches:  nothing — pure. No React, no I/O, no i18n: every user-visible
 *           string is passed IN by the caller (see `labels` below), which is
 *           also what keeps this byte-identical to the public page.
 * Does NOT: render, translate, build hrefs, or cap the list at three plus an
 *           expander — that is presentation and belongs to
 *           WhatsAppQuestionChips.jsx. The order here copies the page's: its
 *           own answers first, then the questions that open WhatsApp. It also does not read the DOM: this is
 *           derivation from the same producer payload the page receives.
 * Related:  frontend/components/WhatsAppQuestionChips.jsx (the public renderer
 *           this mirrors), frontend/lib/quick-answers.js:41,103,
 *           frontend/lib/contact-method.js (isWhatsAppPrimary, MEH-2154).
 * History:  MEH-2155 (creation) · MEH-2385 (category stock set + recipe row
 *           dropped from the public block; only her custom questions remain
 *           as Q3+).
 *
 * ── THE HONESTY PROBLEM THIS SOLVES, AND THE ONE IT DOES NOT ────────────────
 * The dashboard card is titled "שאלות שמופיעות בדף שלך" and then showed
 * "עוד אין שאלות מותאמות" — while the public page was serving a full set of
 * category defaults. A new owner met questions she had never seen on a profile
 * she had just written. This module is what lets the card state the truth.
 *
 * What it does NOT solve: this is a SECOND derivation of the resolution rules,
 * beside the component's own. MEH-2155's scope holds WhatsAppQuestionChips.jsx
 * to read-only (MEH-2154 owns it), so the component was not refactored onto
 * this helper — which would have been the real single-owner fix.
 *
 * That leaves the exact drift risk `workflow.md` § Smell #1 warns about, so it
 * is bound MECHANICALLY rather than by a comment asking the next reader to
 * remember: `__tests__/ResolvedQuestionsParity.test.jsx` renders the REAL
 * component and asserts, item for item, that what it puts on screen is what
 * this function returns. Change either side alone and that test reds. The
 * follow-up that deletes the duplication is to have the component consume this
 * helper; until then, the test is the contract.
 *
 * ── WHY THE LABELS ARE ARGUMENTS ───────────────────────────────────────────
 * Q3+ has to drop any custom question that duplicates Q1/Q2, and the
 * component does that by comparing her raw Hebrew strings against its own
 * TRANSLATED `delivery_to_city` / `ordering_q`
 * (WhatsAppQuestionChips.jsx — the `.filter()` over `custom_questions`).
 * Re-deriving those strings here would make the two implementations agree only
 * in Hebrew: under `/en` the component's comparison stops matching, and a
 * helper that filtered on the Hebrew literals would then disagree with the page
 * it claims to mirror. Taking the resolved strings as inputs means both sides
 * filter on the same values in every locale — including the locale where that
 * filter does not work, which the dashboard must reflect rather than correct.
 */
import { normalizePhone } from "@/lib/utils";
import { buildDeliveryAnswer, hasDeliverySection } from "@/lib/quick-answers";
import { sellsOnlyWorkshops } from "@/lib/submission-gate";
import { paymentAnswer } from "@/lib/payment-info";
import { isWhatsAppPrimary } from "@/lib/contact-method";

/** The city slot in an owner's question template («אפשר משלוח ל[עיר]?»). */
export const CITY_PLACEHOLDER = "[עיר]";

/**
 * The literal the component also strips, on top of the two resolved labels.
 * It is the legacy stock wording ("יש משלוח?") that older custom lists may
 * still carry, not an i18n string, so it is safe to name here — and it lives
 * in one place so a future edit has a single site to update.
 */
const DUPLICATE_OF_DELIVERY = "יש משלוח?";

/** «יש חניה?» and «יש  חניה» ask the same thing. @param {string} q */
const sameQuestionKey = (q) => (q.match(/[^\s?!.]+/g) || []).join(" ");

/**
 * MEH-3506: the questions the business wrote with its own answer, in the order
 * it wrote them. A row with no text on either side is not a question.
 *
 * @param {any} producer
 * @returns {Array<{ id: string, question: string, answer: string }>}
 */
export function ownerFaqs(producer) {
  return (producer?.faqs || []).filter((/** @type {any} */ f) => f?.question && f?.answer);
}

/**
 * MEH-3506: does the business already answer this question itself? Its own
 * answer wins, so an automatic row or a WhatsApp question with the same words
 * is dropped instead of being asked twice.
 *
 * @param {any} producer
 * @returns {(question: string) => boolean}
 */
export function answeredByOwner(producer) {
  const asked = new Set(ownerFaqs(producer).map((f) => sameQuestionKey(f.question)));
  return (question) => asked.has(sameQuestionKey(question));
}

/**
 * The owner's Q3+ rows, as labels — the ONE derivation (MEH-2385 reviewer
 * note: it used to live twice, here and in WhatsAppQuestionChips.jsx, and
 * could drift). `[עיר]` is replaced with `city` when one is given; the two
 * canonical slots (delivery / ordering) and the legacy stock wording are
 * dropped so a row never duplicates Q1 or the primary button (MEH-3460).
 *
 * @param {object|null|undefined} producer
 * @param {{ city?: string, deliveryQuestion: string, orderingQuestion: string }} opts
 * @returns {string[]}
 */
function ownerQuestionLabels(producer, { city = "", deliveryQuestion, orderingQuestion }) {
  return (producer?.custom_questions || [])
    .filter(Boolean)
    .map((q) => (city ? q.replace(CITY_PLACEHOLDER, city) : q))
    .filter((q) => q !== orderingQuestion && q !== deliveryQuestion && q !== DUPLICATE_OF_DELIVERY);
}

/**
 * MEH-3857: the owner's Q3+ rows for the business page, as `{ label, msg }`.
 * The label (what is on screen) reads «[עיր]» as the business's own city,
 * which the server knows, so it never changes after the load; the WhatsApp
 * message reads it as the visitor's saved city when there is one (MEH-2602).
 * A row whose template IS the delivery question («אפשר משלוח ל[עיר]?», the
 * `deliveryTemplate`) is dropped whatever city either side holds, so the
 * dedupe against Q1 cannot depend on browser storage either.
 *
 * @param {object|null|undefined} producer
 * @param {{ city?: string, msgCity?: string, deliveryTemplate?: string, deliveryQuestion: string, orderingQuestion: string }} opts
 * @returns {Array<{ label: string, msg: string }>}
 */
export function ownerQuestionPairs(producer, { city = "", msgCity = "", deliveryTemplate = "", ...labels }) {
  const answered = answeredByOwner(producer);
  return (producer?.custom_questions || [])
    .filter((raw) => raw && raw !== deliveryTemplate)
    .flatMap((raw) => {
      const [label] = ownerQuestionLabels({ custom_questions: [raw] }, { city, ...labels });
      if (!label || answered(label)) return [];
      const c = msgCity || city;
      return [{ label, msg: c ? raw.replace(CITY_PLACEHOLDER, c) : raw }];
    });
}

/**
 * Labels are resolved by the caller from `whatsapp.question_chips`:
 * `deliveryQuestion` = t("delivery_to_city", { city }), `orderingQuestion` =
 * t("ordering_q"), `paymentQuestion` =
 * t("payment_q") (MEH-3035), `cancelQuestion` = t("cancel_q").
 *
 * In each returned item, `answered` is true when the row is answered in-page
 * from her own data, and `channel` is the primary_contact_method the row
 * opens, if any. `usesCustom` = she wrote custom questions (MEH-2385: there is
 * no default set to replace any more).
 *
 * @param {object|null|undefined} producer — public ProducerDetailOut shape
 * @param {{
 *   deliveryQuestion: string,
 *   orderingQuestion: string,
 *   paymentQuestion?: string,
 *   cancelQuestion?: string,
 * }} labels
 * @returns {{
 *   items: Array<{
 *     id: string,
 *     label: string,
 *     answered: boolean,
 *     channel: string|null,
 *     source: "delivery"|"payment"|"cancel"|"faq"|"custom",
 *   }>,
 *   usesCustom: boolean,
 *   customCount: number,
 * }}
 */
export function resolveProducerQuestions(producer, labels) {
  const digits = normalizePhone(producer?.phone);
  const waEnabled = isWhatsAppPrimary(producer) && !!digits;
  const delivery = buildDeliveryAnswer(producer);

  const custom = (producer?.custom_questions || []).filter(Boolean);
  const usesCustom = custom.length > 0;
  const answered = answeredByOwner(producer);

  /** @type {Array<{id: string, label: string, answered: boolean, channel: string|null, source: "delivery"|"payment"|"cancel"|"faq"|"custom"}>} */
  const items = [];

  // Q1 — answered from her delivery data, else a WhatsApp row, else absent.
  // MEH-3460 (20/11): not asked at all when the page has its «משלוח» section —
  // the FAQ section sits right under it and the section is the answer.
  // Nor when she sells workshops and no product: nothing to deliver or pick up.
  if (sellsOnlyWorkshops(producer) || hasDeliverySection(producer) || answered(labels.deliveryQuestion)) {
    // no row: the page answers it with the section itself, or she did (MEH-3506)
  } else if (delivery) {
    items.push({
      id: "delivery",
      label: labels.deliveryQuestion,
      answered: true,
      channel: null,
      source: "delivery",
    });
  } else if (waEnabled) {
    items.push({
      id: "delivery",
      label: labels.deliveryQuestion,
      answered: false,
      channel: "whatsapp",
      source: "delivery",
    });
  }

  // «איך מזמינים?» is no longer a row (19/11): it repeated the primary CTA.

  // MEH-3035: «איך משלמים?» — answered from her payment_info, after Q1 and
  // before her custom questions, exactly where the page puts it.
  if (paymentAnswer(producer?.payment_info) && !answered(labels.paymentQuestion ?? "")) {
    items.push({
      id: "payment",
      label: labels.paymentQuestion,
      answered: true,
      channel: null,
      source: "payment",
    });
  }

  // MEH-4467: «עד מתי אפשר לבטל הזמנה?», from her order settings; 0 hours is an answer.
  if (producer?.order_cancel_cutoff_hours != null && !answered(labels.cancelQuestion ?? "")) {
    items.push({
      id: "cancel",
      label: labels.cancelQuestion,
      answered: true,
      channel: null,
      source: "cancel",
    });
  }

  // MEH-3506: her own questions and answers, on every contact channel.
  for (const faq of ownerFaqs(producer)) {
    items.push({ id: `faq-${faq.id}`, label: faq.question, answered: true, channel: null, source: "faq" });
  }

  // Then her custom questions (MEH-2385: the category stock set no
  // longer renders), minus the two that would duplicate Q1/Q2. WhatsApp-only,
  // per MEH-2154.
  if (waEnabled) {
    ownerQuestionLabels(producer, {
      city: producer?.city || "",
      deliveryQuestion: labels.deliveryQuestion,
      orderingQuestion: labels.orderingQuestion,
    }).filter((label) => !answered(label)).forEach((label, i) => {
      items.push({
        id: `q-${i}`,
        label,
        answered: false,
        channel: "whatsapp",
        source: "custom",
      });
    });
  }

  // MEH-3460 (20/11): no escalation row — it repeated the primary CTA.

  // The page shows its own answers first, then what leaves for WhatsApp (26/12).
  items.sort((a, b) => Number(b.answered) - Number(a.answered));

  return { items, usesCustom, customCount: custom.length };
}
