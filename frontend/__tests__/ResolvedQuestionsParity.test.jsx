/**
 * MEH-2155 — the dashboard's live list IS the public page's list.
 *
 * `lib/resolved-questions.js` is a SECOND derivation of the resolution rules,
 * beside `WhatsAppQuestionChips.jsx`'s own. MEH-2155's scope holds that
 * component to read-only (MEH-2154 owns it), so it was not refactored onto the
 * helper — which is the "two parallel mechanisms" smell `workflow.md` names,
 * and the smell's whole point is that both paths keep working independently
 * while they drift.
 *
 * This file is the mechanical binding that replaces "remember to keep these in
 * sync". It renders the REAL component, scrapes what it actually put on screen,
 * and asserts the helper returns the same labels in the same order. Change
 * either side alone and this reds.
 *
 * WHY IT SCRAPES THE RENDER RATHER THAN COMPARING TWO FUNCTIONS
 * A test that called the component's internals would be comparing the helper
 * against a copy of the helper. The only thing that settles "does the dashboard
 * tell the truth about the page" is what the page's own component renders, so
 * that is the reference — the same reason the MEH-2154 harness scraped hrefs
 * out of a live DOM instead of trusting a returned object.
 *
 * The comparison is against the FULL item list, not the first three: the
 * component caps the visible rows at VISIBLE_MAX behind an "עוד שאלות"
 * expander, which is presentation. The expander is clicked when present so the
 * scrape sees everything.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

import he from "../messages/he.json";

// Resolve the real he.json copy, exactly as quickAnswers.test.js does, so both
// sides of the comparison are fed production strings rather than key names.
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key, vars) => {
    const dict = ns.split(".").reduce((o, k) => o?.[k], he);
    let s = dict?.[key] ?? `${ns}.${key}`;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    return s;
  },
}));

vi.mock("@phosphor-icons/react", () => {
  const Stub = () => <span />;
  return { CaretDown: Stub, WhatsappLogo: Stub, ArrowDown: Stub, Wallet: Stub };
});

vi.mock("@/lib/contact-tracking", () => ({
  pingWhatsAppBeacon: vi.fn(),
  markWhatsAppClickedLocal: vi.fn(),
  trackContactClick: vi.fn(),
}));

import WhatsAppQuestionChips from "@/components/WhatsAppQuestionChips";

const WA_SUFFIX = he.whatsapp.question_chips.wa_suffix;
import { resolveProducerQuestions } from "@/lib/resolved-questions";

const chips = he.whatsapp.question_chips;

// MEH-2602: the delivery chip asks about the VISITOR's city, not the
// business's own; with no visitor city (this test, the owner's dashboard
// preview) it reads «אפשר משלוח לאזור שלי?».
const labelsFor = () => ({
  deliveryQuestion: chips.delivery_to_my_area,
  orderingQuestion: chips.ordering_q,
  paymentQuestion: chips.payment_q,
  cancelQuestion: chips.cancel_q,
});

/**
 * Every question label the component put on screen, in render order.
 *
 * Reads the row types the component emits — the disclosure buttons, the
 * WhatsApp chips — plus the retired jump, escalation and recipe anchors, kept in
 * the selector so a return of any of them surfaces as a mismatch (MEH-2385,
 * MEH-3460) — and strips
 * nothing else,
 * so a row the helper forgets shows up as a length mismatch rather than being
 * quietly skipped.
 */
function renderedLabels(container) {
  const more = screen.queryByTestId("more-questions");
  if (more) fireEvent.click(more);
  const rows = container.querySelectorAll(
    "[data-testid='quick-answer-toggle'],[data-testid='quick-answer-jump'],[data-testid='question-link'],[data-testid='escalation-link']",
  );
  // MEH-2634: a wa.me chip renders the question PLUS a " (וואטסאפ)"
  // destination suffix. That suffix is presentation local to the chip row —
  // resolveProducerQuestions feeds the owner dashboard's preview of her
  // question list, not the consumer chip, so it must not carry it. Stripped
  // here by the component's own exported constant, and ONLY as a trailing
  // match, so every other divergence still shows up as a mismatch.
  return [...rows].map((el) => {
    const text = el.textContent.trim();
    return text.endsWith(WA_SUFFIX.trim()) ? text.slice(0, -WA_SUFFIX.trim().length).trim() : text;
  });
}

const FIXTURES = [
  {
    name: "(a) whatsapp-primary, no custom questions",
    producer: {
      id: 1,
      name: "מאפיית השקמה",
      city: "זכרון יעקב",
      phone: "0501234567",
      primary_contact_method: "whatsapp",
      categories: [{ name: "לחמים ואפייה" }],
      delivery_nationwide: true,
    },
  },
  {
    name: "(b) email-primary, no custom questions",
    producer: {
      id: 2,
      name: "מאפיית השקמה",
      city: "זכרון יעקב",
      phone: "0501234567",
      primary_contact_method: "email",
      contact_email: "hi@shikma.example.com",
      categories: [{ name: "לחמים ואפייה" }],
      delivery_nationwide: true,
    },
  },
  {
    name: "(c) whatsapp-primary WITH custom questions",
    producer: {
      id: 3,
      name: "מאפיית השקמה",
      city: "זכרון יעקב",
      phone: "0501234567",
      primary_contact_method: "whatsapp",
      categories: [{ name: "לחמים ואפייה" }],
      custom_questions: ["יש חלה לשבת?", "אפשר להזמין לאירוע?"],
      delivery_nationwide: true,
    },
  },
  {
    name: "(d) no channel at all — the page shows nothing",
    producer: { id: 4, name: "בלי כלום", primary_contact_method: "email" },
  },
  {
    name: "(e) pickup-only, phone present, whatsapp-primary",
    producer: {
      id: 5,
      name: "מאפיית השקמה",
      city: "עכו",
      phone: "0501234567",
      primary_contact_method: "whatsapp",
      categories: [{ name: "ירקות" }],
      offers_delivery: false,
      has_physical_location: true,
    },
  },
  {
    // MEH-2385 reviewer: the custom list carries a duplicate of Q2, the legacy
    // stock wording of Q1, and a [עיר] placeholder — both sides must drop the
    // two duplicates and fill the city the same way.
    name: "(c2) whatsapp-primary, custom list with duplicates of Q1/Q2 + [עיר]",
    producer: {
      id: 31,
      name: "מאפיית השקמה",
      city: "זכרון יעקב",
      phone: "0501234567",
      primary_contact_method: "whatsapp",
      categories: [{ name: "לחמים ואפייה" }],
      custom_questions: [chips.ordering_q, "יש משלוח?", "יש משלוח ל[עיר] בשישי?", "יש חלה לשבת?"],
      delivery_nationwide: true,
    },
  },
  {
    name: "(g) whatsapp-primary WITH payment_info (MEH-3035)",
    producer: {
      id: 5,
      name: "מאפיית השקמה",
      city: "זכרון יעקב",
      phone: "0501234567",
      primary_contact_method: "whatsapp",
      categories: [{ name: "לחמים ואפייה" }],
      delivery_nationwide: true,
      payment_info: { methods: ["bit", "cash"], timing: "on_pickup", note: null },
    },
  },
  {
    // 19/11: the delivery question is a jump to #section-delivery (the
    // business in Sapir's screenshot: external order form + 48 areas).
    name: "(i) external-order primary, delivery section on the page → no delivery row (MEH-3460)",
    producer: {
      id: 7,
      name: "פרדס הדגמה",
      city: "פרדס חנה כרכור",
      phone: "0501234567",
      primary_contact_method: "external_order",
      external_order_form: "order.example.com",
      offers_delivery: true,
      delivery_areas: [{ city: "כפר חיים" }, { city: "חדרה" }, { city: "תלמי אלעזר" }, { city: "גבעת ניל״י" }, { city: "עין שמר" }],
      // keeps the section alive: the delivery row is gone, payment stays
      payment_info: { methods: ["bit"], timing: null, note: null },
    },
  },
  {
    name: "(h) email-primary, payment timing only (MEH-3035)",
    producer: {
      id: 6,
      name: "מאפיית השקמה",
      city: "זכרון יעקב",
      phone: "0501234567",
      primary_contact_method: "email",
      contact_email: "hi@shikma.example.com",
      categories: [{ name: "לחמים ואפייה" }],
      payment_info: { methods: [], timing: "deposit", note: null },
    },
  },
];

describe("MEH-2155 — resolveProducerQuestions mirrors WhatsAppQuestionChips", () => {
  it.each(FIXTURES)("$name", ({ producer }) => {
    const { container } = render(<WhatsAppQuestionChips producer={producer} />);
    const fromPage = renderedLabels(container);
    const fromHelper = resolveProducerQuestions(producer, labelsFor(producer)).items.map(
      (i) => i.label,
    );
    expect(fromHelper).toEqual(fromPage);
  });

  // The control for the four positive cases above. Without it, a helper that
  // returned [] for everything and a component that rendered nothing would
  // agree perfectly, five times, and this file would report five passes.
  it("the reference actually rendered something in the channel-bearing cases", () => {
    const counts = FIXTURES.filter((f) => f.producer.phone || f.producer.contact_email).map(
      ({ producer }) => {
        const { container, unmount } = render(<WhatsAppQuestionChips producer={producer} />);
        const n = renderedLabels(container).length;
        unmount();
        return n;
      },
    );
    expect(counts.length).toBe(8); // (a) (b) (c) (e) (c2) (g) (h) (i)
    for (const n of counts) expect(n).toBeGreaterThan(0);
  });

  it("fixture (d) is genuinely the empty case on both sides", () => {
    const { producer } = FIXTURES.find((f) => f.name.startsWith("(d)"));
    const { container } = render(<WhatsAppQuestionChips producer={producer} />);
    expect(container.innerHTML).toBe("");
    expect(resolveProducerQuestions(producer, labelsFor(producer)).items).toEqual([]);
  });
});

describe("a business that sells workshops and no product", () => {
  const host = { phone: "0501234567", city: "חיפה", has_physical_location: true, offers_delivery: false, products: [], owner_experiences_count: 2 };

  it("is not asked about delivery, on the page and in the dashboard", () => {
    const { container } = render(<WhatsAppQuestionChips producer={host} workshopsOnly />);
    expect(renderedLabels(container)).toEqual([]);
    expect(resolveProducerQuestions(host, labelsFor(host)).items).toEqual([]);
  });

  it("is asked once it has a product, or before it has a workshop", () => {
    for (const p of [{ ...host, products: [{ id: "1" }] }, { ...host, owner_experiences_count: 0 }]) {
      expect(resolveProducerQuestions(p, labelsFor(p)).items.map((i) => i.id)).toEqual(["delivery"]);
    }
  });
});

describe("the owner-question derivation is shared (MEH-2385 reviewer)", () => {
  it("drops the Q1/Q2 duplicates and fills [עיר] identically on both sides", () => {
    const { producer } = FIXTURES.find((f) => f.name.startsWith("(c2)"));
    const custom = resolveProducerQuestions(producer, labelsFor(producer))
      .items.filter((i) => i.source === "custom")
      .map((i) => i.label);
    expect(custom).toEqual(["יש משלוח לזכרון יעקב בשישי?", "יש חלה לשבת?"]);
  });
});

describe("the annotations the dashboard renders", () => {
  it("marks the data-driven rows answered and the chips by channel", () => {
    const producer = FIXTURES[1].producer; // email-primary
    const { items } = resolveProducerQuestions(producer, labelsFor(producer));
    const byId = Object.fromEntries(items.map((i) => [i.id, i]));

    // Q1 is answered from her own delivery data — never a chip.
    expect(byId.delivery).toMatchObject({ answered: true, channel: null });
    // «איך מזמינים?» is gone (19/11): it only repeated the primary CTA.
    expect(byId.ordering).toBeUndefined();
    // MEH-3460: no escalation row — it repeated the primary button.
    expect(byId.escalation).toBeUndefined();
    // …and no WhatsApp-only rows survive for a non-WhatsApp business.
    expect(byId.recipe).toBeUndefined();
    expect(items.some((i) => i.source === "category")).toBe(false);
  });

  it("labels her own questions as custom, not as category defaults", () => {
    const producer = FIXTURES[2].producer;
    const { items, usesCustom, customCount } = resolveProducerQuestions(
      producer,
      labelsFor(producer),
    );
    expect(usesCustom).toBe(true);
    expect(customCount).toBe(2);
    expect(items.filter((i) => i.source === "custom").map((i) => i.label)).toEqual([
      "יש חלה לשבת?",
      "אפשר להזמין לאירוע?",
    ]);
    expect(items.some((i) => i.source === "category")).toBe(false);
  });

  it("reports no category rows when she has written none (MEH-2385)", () => {
    const producer = FIXTURES[0].producer;
    const { items, usesCustom, customCount } = resolveProducerQuestions(
      producer,
      labelsFor(producer),
    );
    expect(usesCustom).toBe(false);
    expect(customCount).toBe(0);
    // The stock question is gone from the public block, so the live list is
    // exactly the rows the page shows — nothing she never wrote.
    expect(items.map((i) => i.source)).toEqual(["delivery"]);
    expect(items.some((i) => i.source === "category")).toBe(false);
  });
});

// MEH-3506 — the questions the business answered itself.
const FAQ = (id, question, answer = `תשובה ${id}`) => ({ id: String(id), question, answer });

describe("the owner's own questions and answers (MEH-3506)", () => {
  const base = {
    id: 40,
    name: "מאפיית השקמה",
    city: "זכרון יעקב",
    phone: "0501234567",
    primary_contact_method: "whatsapp",
    delivery_nationwide: true,
    payment_info: { methods: ["bit"], timing: null, note: null },
    custom_questions: ["יש חלה לשבת?", "יש חניה?"],
  };
  const both = (producer) => {
    const { container, unmount } = render(<WhatsAppQuestionChips producer={producer} />);
    const pageLabels = [...renderedLabels(container)];
    unmount();
    const items = resolveProducerQuestions(producer, labelsFor()).items;
    expect(items.map((i) => i.label)).toEqual(pageLabels);
    return items;
  };

  it("sit after the automatic answers and before the WhatsApp questions", () => {
    const items = both({ ...base, faqs: [FAQ(1, "כמה זמן מראש מזמינים?")] });
    expect(items.map((i) => i.source)).toEqual(["delivery", "payment", "faq", "custom", "custom"]);
    expect(items[2]).toMatchObject({ answered: true, channel: null });
  });

  it("the cancel question sits after payment, also when she wrote other answers", () => {
    const items = both({ ...base, order_cancel_cutoff_hours: 24, faqs: [FAQ(1, "כמה זמן מראש מזמינים?")] });
    expect(items.map((i) => i.source)).toEqual(["delivery", "payment", "cancel", "faq", "custom", "custom"]);
  });

  it("0 hours still asks it; no orders on the site, or her own answer, does not", () => {
    const cancel = (extra) => both({ ...base, ...extra }).filter((i) => i.source === "cancel").length;
    expect(cancel({ order_cancel_cutoff_hours: 0 })).toBe(1);
    expect(cancel({ order_cancel_cutoff_hours: null })).toBe(0);
    expect(cancel({})).toBe(0);
    expect(cancel({ order_cancel_cutoff_hours: 24, faqs: [FAQ(1, chips.cancel_q)] })).toBe(0);
  });

  it("win over a WhatsApp question and an automatic row that ask the same", () => {
    const items = both({ ...base, faqs: [FAQ(1, "יש  חניה"), FAQ(2, chips.payment_q), FAQ(3, chips.delivery_to_my_area)] });
    expect(items.map((i) => i.source)).toEqual(["faq", "faq", "faq", "custom"]);
    expect(items[3].label).toBe("יש חלה לשבת?");
  });

  it("show on a business whose channel is not WhatsApp, and skip a row with no answer", () => {
    const items = both({
      id: 41, name: "חווה", primary_contact_method: "email", contact_email: "a@b.example.com",
      faqs: [FAQ(1, "יש חניה?"), FAQ(2, "ריקה?", "")],
    });
    expect(items.map((i) => i.label)).toEqual(["יש חניה?"]);
  });
});

describe("the answer on the page (MEH-3506)", () => {
  const farm = (faqs) => ({ id: 42, name: "חווה", primary_contact_method: "email", faqs });

  it("one question: starts open, and closes on a tap", () => {
    render(<WhatsAppQuestionChips producer={farm([FAQ(1, "יש חניה?", "כן.\nליד השער")])} />);
    expect(screen.getByTestId("owner-faq-answer").textContent).toBe("כן.\nליד השער");
    expect(screen.getByTestId("owner-faq-answer")).toBeVisible();
    fireEvent.click(screen.getByTestId("quick-answer-toggle"));
    expect(screen.getByTestId("owner-faq-answer")).not.toBeVisible();
  });

  it("ten questions: all closed, three shown, the rest behind «עוד שאלות»", () => {
    render(<WhatsAppQuestionChips producer={farm(Array.from({ length: 10 }, (_, i) => FAQ(i, `שאלה ${i}?`)))} />);
    screen.getAllByTestId("owner-faq-answer").forEach((a) => expect(a).not.toBeVisible());
    fireEvent.click(screen.getByTestId("more-questions"));
    const toggles = screen.getAllByTestId("quick-answer-toggle");
    expect(toggles).toHaveLength(10);
    fireEvent.click(toggles[9]);
    expect(screen.getAllByTestId("quick-answer").filter((row) => row.open).map((row) => within(row).getByTestId("owner-faq-answer")).map((a) => a.textContent)).toEqual(["תשובה 9"]);
  });

  it("HTML in an answer stays text", () => {
    render(<WhatsAppQuestionChips producer={farm([FAQ(1, "ש?", "<img src=x onerror=alert(1)>")])} />);
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByTestId("owner-faq-answer").textContent).toContain("<img");
  });
});
