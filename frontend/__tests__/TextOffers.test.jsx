/**
 * MEH-2572 — the offers under «תיאור העסק» after a save: a fact of the text to
 * its field, a value the assistant read in one tap, and then its sentence out of
 * the text, with «ביטול». Nothing changes without a click.
 *
 * The card, the hook and the rows run for real; only the API is a mock.
 */
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import useTextOffers from "@/hooks/useTextOffers";
import { factOffers, movedSentence, valueOffers, withoutSentence } from "@/lib/text-offers";
import { DescriptionCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const D = he.dashboard.producer.description_card;
const O = he.dashboard.producer.text_offers;
const OPENING = "מאפייה קטנה עם לחמי מחמצת.";
const PHONE_LINE = "טלפון להזמנות: 052-1234567.";
const READ_URL = "/producers/me/page-fill/read";
const EMPTY_DRAFT = { category_ids: [], delivery_cities: [] };

/** The server's copy, as edit/page.js holds it. */
let server;
function Page({ onOpenCard, blocked }) {
  const [profile, setProfile] = useState(server);
  const [fillKey, setFillKey] = useState(0);
  const offers = useTextOffers(profile, async (onReseed) => {
    setProfile({ ...server });
    onReseed();
    setFillKey((k) => k + 1);
  });
  return (
    <DescriptionCard
      key={fillKey}
      profile={profile}
      onSave={(patch) => setProfile((p) => ({ ...p, ...patch }))}
      textOffers={offers}
      onOpenCard={onOpenCard}
      blocked={blocked}
    />
  );
}

function renderPage(profile, props = {}) {
  server = { id: "p1", dismissed_hints: [], locations: [], description: "", ...profile };
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <Page {...props} />
    </NextIntlClientProvider>,
  );
}
/** Lets the save and the page reseed that a click starts finish. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
const box = () => screen.getByDisplayValue((v) => v === server.description || v.startsWith("מאפייה"), { selector: "textarea" });
const write = (text) => fireEvent.change(box(), { target: { value: text } });
const save = async () => {
  fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
  await settle();
};
const hide = async (row, label) => {
  fireEvent.click(within(screen.getByTestId(`text-offer-${row}`)).getByRole("button", { name: /אפשרויות/ }));
  await settle();
  fireEvent.click(await screen.findByRole("menuitem", { name: label }));
  await settle();
};
const draftIs = (draft) => api.post.mockResolvedValue({ data: { draft: { ...EMPTY_DRAFT, ...draft } } });

beforeEach(() => {
  vi.clearAllMocks();
  api.put.mockImplementation(async (url, body) => {
    if (url === "/producers/me") server = { ...server, ...body };
    if (url.endsWith("dismissed-hints")) {
      const rest = server.dismissed_hints.filter((k) => k !== body.key);
      server = { ...server, dismissed_hints: body.dismissed ? [...rest, body.key] : rest };
    }
    return { data: { ...server } };
  });
  draftIs({});
});

describe("offers after a save (MEH-2572)", () => {
  it("offers nothing before a save, and nothing when the text holds no fact", async () => {
    renderPage({ description: OPENING });
    expect(screen.queryByTestId("text-offers")).not.toBeInTheDocument();
    write(`${OPENING} אופים כל בוקר.`);
    await save();
    expect(screen.queryByTestId("text-offers")).not.toBeInTheDocument();
  });

  it("one fact: a row that opens its card", async () => {
    const onOpenCard = vi.fn();
    renderPage({ description: OPENING }, { onOpenCard });
    write(`${OPENING} המחיר 25 ₪.`);
    await save();
    fireEvent.click(await screen.findByRole("button", { name: `${O.rows.price.cta}: ${O.rows.price.label}` }));
    expect(onOpenCard).toHaveBeenCalledWith("products");
  });

  it("many: three rows at a time, and the next comes up when one is hidden", async () => {
    renderPage({ description: OPENING });
    write(`${OPENING} המחיר 25 ₪. יש מבצע. www.example.co.il הוא האתר. ${PHONE_LINE}`);
    draftIs({ phone: "0521234567" });
    await save();
    const list = await screen.findByTestId("text-offers");
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(3));
    const waiting = ["price", "promo", "link"].filter((code) => !screen.queryByTestId(`text-offer-fact-${code}`));
    expect(waiting).toHaveLength(1);
    const shown = ["price", "promo", "link"].find((code) => !waiting.includes(code));
    await hide(`fact-${shown}`, he.dashboard.producer.questions.not_relevant);
    expect(await screen.findByTestId(`text-offer-fact-${waiting[0]}`)).toBeInTheDocument();
    expect(server.dismissed_hints).toEqual([`about:${shown}`]);
    fireEvent.click(within(screen.getByTestId("text-offers-undo")).getByRole("button"));
    await settle();
    expect(await screen.findByTestId(`text-offer-fact-${shown}`)).toBeInTheDocument();
    expect(server.dismissed_hints).toEqual([]);
  });

  it("a sentence she keeps is not asked about again, and «ביטול» asks again", async () => {
    draftIs({ phone: "0521234567" });
    renderPage({ description: OPENING });
    write(`${OPENING} ${PHONE_LINE}`);
    await save();
    fireEvent.click(within(await screen.findByTestId("text-offer-value-phone")).getByRole("button", { name: new RegExp(`^${O.value_cta}:`) }));
    await settle();
    await screen.findByTestId("text-offer-move-phone");
    await hide("move-phone", O.move_keep);
    expect(screen.queryByTestId("text-offer-move-phone")).not.toBeInTheDocument();
    expect(server.description).toContain("052-1234567");
    fireEvent.click(within(screen.getByTestId("text-offers-undo")).getByRole("button"));
    await settle();
    expect(screen.getByTestId("text-offer-move-phone")).toBeInTheDocument();
  });

  it("a save of the tagline alone does not send the text to the model", async () => {
    renderPage({ description: OPENING });
    fireEvent.change(screen.getAllByRole("textbox").find((el) => el !== box()), { target: { value: "לחם טוב" } });
    await save();
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(api.post).not.toHaveBeenCalled();
  });

  it("a failed read says nothing: the save went through", async () => {
    api.post.mockRejectedValue({ response: { status: 429 } });
    renderPage({ description: OPENING });
    write(`${OPENING} אופים כל בוקר.`);
    await save();
    expect(api.post).toHaveBeenCalledWith(READ_URL, { text: `${OPENING} אופים כל בוקר.` });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("accept, then move the sentence out", () => {
  it("adds the value, offers its sentence, removes it, and «ביטול» puts it back", async () => {
    draftIs({ phone: "0521234567" });
    renderPage({ description: OPENING });
    const text = `${OPENING} ${PHONE_LINE}`;
    write(text);
    await save();
    const row = await screen.findByTestId("text-offer-value-phone");
    expect(server.phone).toBeUndefined();
    fireEvent.click(within(row).getByRole("button", { name: new RegExp(`^${O.value_cta}:`) }));
    await settle();
    expect(server.phone).toBeTruthy();
    expect(server.description).toBe(text);

    const move = await screen.findByTestId("text-offer-move-phone");
    expect(move).toHaveTextContent("052-1234567");
    fireEvent.click(within(move).getByRole("button", { name: new RegExp(`^${O.move_cta}:`) }));
    await settle();
    expect(server.description).toBe(OPENING);
    expect(box()).toHaveValue(OPENING);
    expect(api.post).toHaveBeenCalledTimes(1);

    fireEvent.click(within(screen.getByTestId("text-offers-undo")).getByRole("button"));
    await settle();
    expect(server.description).toBe(text);
    expect(screen.queryByTestId("text-offer-move-phone")).not.toBeInTheDocument();
  });

  it("waits while another card holds unsaved edits", async () => {
    draftIs({ phone: "0521234567" });
    renderPage({ description: OPENING }, { blocked: true });
    write(`${OPENING} ${PHONE_LINE}`);
    await save();
    const row = await screen.findByTestId("text-offer-value-phone");
    fireEvent.click(within(row).getByRole("button", { name: new RegExp(`^${O.value_cta}:`) }));
    await settle();
    expect(server.phone).toBeUndefined();
    expect(screen.getByText(he.page_fill.blocked)).toBeInTheDocument();
  });
});

describe("the kashrut row follows the server", () => {
  it("shows only when the server hides a sentence, and cannot be dismissed", () => {
    expect(factOffers({ description: "הכל כשר למהדרין." })).not.toContain("kashrut");
    expect(factOffers({ description: "הכל כשר למהדרין.", kashrut_text_hidden: true })).toEqual(["kashrut"]);
  });

  it("is drawn without the ⋮ menu", async () => {
    api.put.mockImplementation(async (_url, body) => {
      server = { ...server, ...body, kashrut_text_hidden: true };
      return { data: server };
    });
    renderPage({ description: OPENING });
    write(`${OPENING} הכל כשר למהדרין.`);
    await save();
    const row = await screen.findByTestId("text-offer-fact-kashrut");
    expect(within(row).getAllByRole("button")).toHaveLength(1);
  });
});

describe("nothing she typed or saved is written over", () => {
  it("text typed while the save runs stays, and the card is unsaved", async () => {
    let answer;
    renderPage({ description: OPENING });
    api.put.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    write(`${OPENING} אופים כל בוקר.`);
    fireEvent.click(screen.getByRole("button", { name: D.save_cta }));
    write(`${OPENING} אופים כל בוקר. גם בשישי.`);
    await act(async () => answer({ data: { ...server } }));
    expect(box()).toHaveValue(`${OPENING} אופים כל בוקר. גם בשישי.`);
  });

  it("«ביטול» is gone once a newer text was saved", async () => {
    draftIs({ phone: "0521234567" });
    renderPage({ description: OPENING });
    write(`${OPENING} ${PHONE_LINE}`);
    await save();
    fireEvent.click(within(await screen.findByTestId("text-offer-value-phone")).getByRole("button", { name: new RegExp(`^${O.value_cta}:`) }));
    await settle();
    fireEvent.click(within(await screen.findByTestId("text-offer-move-phone")).getByRole("button", { name: new RegExp(`^${O.move_cta}:`) }));
    await settle();
    expect(screen.getByTestId("text-offers-undo")).toBeInTheDocument();
    write(`${OPENING} אופים כל בוקר.`);
    await save();
    expect(screen.queryByTestId("text-offers-undo")).not.toBeInTheDocument();
  });

  it("a value is not offered over a field she filled, and the contact button waits for its channel", () => {
    const draft = { ...EMPTY_DRAFT, phone: "0521234567", primary_contact_method: "phone" };
    expect(valueOffers(draft, {}).map((r) => r.key)).toEqual(["phone"]);
    expect(valueOffers(draft, { phone: "0547654321" }).map((r) => r.key)).toEqual(["primary_contact_method"]);
  });
});

describe("rows only for what the text says (review cases, 27/12)", () => {
  it.each(["לחם טרי. אין איסוף עצמי.", "לחם טרי, לא ניתן לשלם באשראי.", "לחם טרי. מינימום להזמנה 100 ₪."])("none for «%s»", (description) => {
    expect(factOffers({ description })).toEqual([]);
  });
});

describe("which sentence may leave", () => {
  const areas = (...days) => ({ offers_delivery: true, delivery_areas: [{ city: "חיפה", delivery_days: days }] });

  it("one that says only the fact, once the field holds every detail", () => {
    const text = "שוק איכרים.\nמשלוחים בימי שלישי וחמישי.\nנתראה.";
    const sentence = movedSentence(text, "delivery_days", { profile: areas("שלישי", "חמישי") });
    expect(sentence).toBe("משלוחים בימי שלישי וחמישי");
    expect(withoutSentence(text, sentence)).toBe("שוק איכרים.\nנתראה.");
    expect(movedSentence("לחם.\nמאז 1998.", "year", { profile: { established_year: 1998 } })).toBe("מאז 1998");
  });

  const cash = { payment_info: { methods: ["cash"] } };
  it.each([
    ["a day is missing from the field", "לחם.\nמשלוחים בימי שלישי וחמישי.", "delivery_days", { profile: areas("חמישי") }],
    ["delivery was turned off", "לחם.\nמשלוחים בימי חמישי.", "delivery_days", { profile: { ...areas("חמישי"), offers_delivery: false } }],
    ["it says more", "לחם.\nמשלוחים יוצאים בכל יום חמישי עם סלסלת ירקות.", "delivery_days", { profile: areas("חמישי") }],
    ["the next sentence leans on it", "לחם. משלוחים יוצאים בכל יום חמישי. לגוש עציון פעם בחודש.", "delivery_days", { profile: areas("חמישי") }],
    ["nothing would be left", "משלוחים יוצאים בכל יום חמישי.", "delivery_days", { profile: areas("חמישי") }],
    ["one method of three is marked", "לחם.\nמשלמים במזומן, בביט או בפייבוקס.", "payment", { profile: cash }],
    ["the year is another one", "לחם.\nמאז 1998.", "year", { profile: { established_year: 2001 } }],
    ["a fee has tiers", "לחם.\nדמי משלוח 29₪, ו-15₪ בהזמנה מעל 350₪.", "delivery_fee", { profile: { offers_delivery: true, delivery_fee: 29 } }],
    ["a dash makes it a range", "לחם.\nמשלוחים בימים ראשון-חמישי.", "delivery_days", { profile: areas("ראשון", "חמישי") }],
    ["cards are not marked", "לחם.\nתשלום במזומן או בכרטיס.", "payment", { profile: cash }],
    ["an exception follows", "לחם. משלוחים בימי חמישי. לא בחגים.", "delivery_days", { profile: areas("חמישי") }],
    ["another exception follows", "לחם. משלוחים בימי חמישי. חוץ מחגים.", "delivery_days", { profile: areas("חמישי") }],
    ["it goes on in the next line", "לחם.\nמשלוחים בימי חמישי\nלאזור חיפה בלבד", "delivery_days", { profile: areas("חמישי") }],
    ["it is a heading of a list", "לחם.\nתשלום:\nמזומן", "payment", { profile: cash }],
    ["the phone was changed since", "לחם.\nטלפון 050-1234567.", "phone", { profile: { phone: "0527654321" }, row: { key: "phone", value: "0501234567" } }],
    ["it says the number is on WhatsApp", "לחם.\nוואטסאפ 050-1234567.", "phone", { profile: { phone: "0501234567" }, row: { key: "phone", value: "0501234567" } }],
    ["there is a second phone", "לחם.\nלהזמנות 050-1234567 או 052-7654321.", "phone", { profile: { phone: "0501234567" }, row: { key: "phone", value: "0501234567" } }],
  ])("not when %s", (_why, text, code, on) => {
    expect(movedSentence(text, code, on)).toBeNull();
  });
});
