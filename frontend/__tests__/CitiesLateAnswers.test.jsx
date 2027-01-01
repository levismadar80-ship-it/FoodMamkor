// MEH-4467: a slow answer to the towns field is dropped once it is no longer
// the last question: a newer text, Escape, a pick, a press elsewhere.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import api from "@/lib/api";
import CitiesAutocomplete from "@/components/CitiesAutocomplete";
import Pressable from "@/components/ui/Pressable";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

const wrap = (node) => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{node}</NextIntlClientProvider>
);

/** Every call waits until its test answers it. */
function held(mock) {
  const waiting = [];
  mock.mockImplementation((url, sent) => new Promise((resolve) => waiting.push({ url, sent, answer: (data) => act(async () => resolve({ data })) })));
  return waiting;
}
const pass = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("a late answer", () => {
  it("towns: the list of an older text never replaces the newer one", async () => {
    const asked = held(api.get);
    render(wrap(<CitiesAutocomplete value={[]} onChange={() => {}} />));
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "ח" } });
    await pass(300);
    fireEvent.change(input, { target: { value: "רע" } });
    await pass(300);
    await asked[1].answer(["רעננה"]);
    await asked[0].answer(["חיפה", "חדרה"]);
    expect(screen.getAllByRole("option").map((row) => row.textContent)).toEqual(["רעננה"]);
  });

  it.each([["the timer", null], ["Enter", "Enter"]])("towns: the list does not open after Escape, asked by %s", async (_by, key) => {
    const asked = held(api.get);
    render(wrap(<CitiesAutocomplete value={[]} onChange={() => {}} />));
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "ח" } });
    if (key) fireEvent.keyDown(input, { key });
    else await pass(300);
    expect(asked).toHaveLength(1);
    fireEvent.keyDown(input, { key: "Escape" });
    await asked[0].answer(["חיפה", "חדרה"]);
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("towns: the list does not reopen after a town was picked", async () => {
    const asked = held(api.get);
    render(wrap(<CitiesAutocomplete value={[]} onChange={() => {}} />));
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "רע" } });
    await pass(300);
    await asked[0].answer(["רעננה", "רעות"]);
    fireEvent.change(input, { target: { value: "רענ" } });
    await pass(300);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.queryByRole("option")).toBeNull();
    await asked[1].answer(["רעננה"]);
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("towns: the list does not open after a press elsewhere added the town", async () => {
    const asked = held(api.get);
    const onChange = vi.fn();
    render(wrap(<><CitiesAutocomplete value={[]} onChange={onChange} /><Pressable>שמירה</Pressable></>));
    const input = screen.getByRole("combobox");
    act(() => input.focus());
    fireEvent.change(input, { target: { value: "רעננ" } });
    await pass(300);
    await asked[0].answer(["רעננה"]);
    fireEvent.change(input, { target: { value: "רעננה" } });
    await pass(300);
    const save = screen.getByRole("button", { name: "שמירה" });
    fireEvent.pointerDown(save);
    fireEvent.click(save);
    expect(onChange).toHaveBeenCalledWith(["רעננה"]);
    await asked[1].answer(["רעננה", "רעות"]);
    expect(screen.queryByRole("option")).toBeNull();
  });
});
