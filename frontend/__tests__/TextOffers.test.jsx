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
import { factOffers, movedSentence, withoutSentence } from "@/lib/text-offers";
import { DescriptionCard } from "@/app/[locale]/producer/dashboard/edit/cards";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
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
  const offers = useTextOffers(profile, async () => {
    setProfile({ ...server });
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
const box = () => screen.getByDisplayValue((v) => v === server.description || v.startsWith("מאפייה"), { selector: "textarea" });
const write = (text) => fireEvent.change(box(), { target: { value: text } });
const save = async () => {
  await act(async () => fireEvent.click(screen.getByRole("button", { name: D.save_cta })));
};
const draftIs = (draft) => api.post.mockResolvedValue({ data: { draft: { ...EMPTY_DRAFT, ...draft } } });

beforeEach(() => {
  vi.clearAllMocks();
  api.put.mockImplementation(async (url, body) => {
    if (url === "/producers/me") server = { ...server, ...body };
    if (url.endsWith("dismissed-hints")) server = { ...server, dismissed_hints: body.dismissed_hints };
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
    expect(screen.queryByTestId("text-offer-fact-link")).not.toBeInTheDocument();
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
    await act(async () => fireEvent.click(within(row).getByRole("button", { name: new RegExp(`^${O.value_cta}:`) })));
    expect(server.phone).toBeTruthy();
    expect(server.description).toBe(text);

    const move = await screen.findByTestId("text-offer-move-phone");
    expect(move).toHaveTextContent("052-1234567");
    await act(async () => fireEvent.click(within(move).getByRole("button", { name: new RegExp(`^${O.move_cta}:`) })));
    expect(server.description).toBe(OPENING);
    expect(box()).toHaveValue(OPENING);
    expect(api.post).toHaveBeenCalledTimes(1);

    await act(async () => fireEvent.click(within(screen.getByTestId("text-offers-undo")).getByRole("button")));
    expect(server.description).toBe(text);
    expect(screen.queryByTestId("text-offer-move-phone")).not.toBeInTheDocument();
  });

  it("waits while another card holds unsaved edits", async () => {
    draftIs({ phone: "0521234567" });
    renderPage({ description: OPENING }, { blocked: true });
    write(`${OPENING} ${PHONE_LINE}`);
    await save();
    const row = await screen.findByTestId("text-offer-value-phone");
    await act(async () => fireEvent.click(within(row).getByRole("button", { name: new RegExp(`^${O.value_cta}:`) })));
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

describe("which sentence may leave (texts from the live site)", () => {
  it("one that says only the fact", () => {
    const text = "שוק איכרים.\nמזמינים עד 20:30 ביום שלפני המשלוח.\nנתראה.";
    const sentence = movedSentence(text, "cutoff");
    expect(sentence).toBe("מזמינים עד 20:30 ביום שלפני המשלוח");
    expect(withoutSentence(text, sentence)).toBe("שוק איכרים.\nנתראה.");
  });

  it.each([
    ["it says more", "פרחים. משלוחים יוצאים בכל יום חמישי עם סלסלת ירקות.", "delivery_days"],
    ["the next sentence leans on it", "ירקות. משלוחים יוצאים בכל יום חמישי. לגוש עציון פעם בחודש.", "delivery_days"],
    ["nothing would be left", "משלוחים יוצאים בכל יום חמישי.", "delivery_days"],
  ])("not when %s", (_why, text, code) => {
    expect(movedSentence(text, code)).toBeNull();
  });
});
