// MEH-4467 — «מה היה קשה או לא ברור?» on the dashboard home, asked once.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

const post = vi.fn();
vi.mock("@/lib/api", () => ({ default: { post: (...args) => post(...args) } }));

const { default: OpeningQuestion } = await import("@/components/producer/OpeningQuestion");
const S = he.dashboard.producer.opening_question;
const SEND = he.dashboard.producer.orders.actions.send;
const LATER = he.dashboard.producer.orders.intro.later;

const ask = (producerId = "p1") =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <OpeningQuestion producerId={producerId} />
    </NextIntlClientProvider>
  );
const field = () => screen.getByLabelText(new RegExp(S.question.replace("?", "\\?")));
const button = (name) => screen.getByRole("button", { name });

beforeEach(() => {
  localStorage.clear();
  post.mockReset();
});

describe("OpeningQuestion", () => {
  it("sends what was typed, thanks, and is not asked again on this device", async () => {
    post.mockResolvedValue({});
    const { unmount } = ask();
    fireEvent.change(field(), { target: { value: " אזורי המשלוח " } });
    fireEvent.click(button(SEND));
    expect(await screen.findByRole("status")).toHaveTextContent(S.thanks);
    expect(post).toHaveBeenCalledWith("/producers/me/answer", { place: "shop_opened", text: "אזורי המשלוח" });
    unmount();
    const { container } = ask();
    expect(container).toBeEmptyDOMElement();
  });

  it("with nothing typed, «שליחה» leads to the field and sends nothing", () => {
    ask();
    fireEvent.change(field(), { target: { value: "  " } });
    fireEvent.click(button(SEND));
    expect(field()).toHaveFocus();
    expect(post).not.toHaveBeenCalled();
  });

  it("«לא עכשיו» closes it for this business only, and sends nothing", () => {
    const { container, unmount } = ask();
    fireEvent.click(button(LATER));
    expect(container).toBeEmptyDOMElement();
    expect(post).not.toHaveBeenCalled();
    unmount();
    ask("p2");
    expect(field()).toBeInTheDocument();
  });

  it("cannot be closed while an answer is on its way", async () => {
    let done;
    post.mockReturnValue(new Promise((resolve) => { done = resolve; }));
    ask();
    fireEvent.change(field(), { target: { value: "התמונות" } });
    fireEvent.click(button(SEND));
    expect(button(LATER)).toBeDisabled();
    done({});
    expect(await screen.findByRole("status")).toHaveTextContent(S.thanks);
  });

  it("a failed send keeps the words and can be sent again", async () => {
    post.mockRejectedValueOnce({ response: { status: 500, data: {} } });
    ask();
    fireEvent.change(field(), { target: { value: "התמונות" } });
    fireEvent.click(button(SEND));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(field()).toHaveValue("התמונות");
    await waitFor(() => expect(button(SEND)).toBeEnabled());
  });
});
