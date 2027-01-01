/**
 * MEH-4467 — an answer to an older question, arriving late, must not draw over
 * the newer one. Each case holds the first answer back, asks again, and lets it
 * go last. Also here: a card that kept its own copy of what another card edits.
 *
 * The last test reads the code: a read sent from a timer sets state only after
 * it checked that it is still the last one asked. Clearing the timer is not
 * enough, since it stops only a request that was not sent yet.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import ExperienceForm from "@/components/ExperienceForm";
import FridayDeliveryStrip from "@/components/FridayDeliveryStrip";
import ProductOrganizer from "@/components/ProductOrganizer";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/components/CitySearch", () => ({ default: () => null }));
vi.mock("@/components/AddressSearch", () => ({ default: () => null }));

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
  it("workshop form: a «rejected» for a text already corrected does not lock the send button", async () => {
    const asked = held(api.post);
    render(wrap(<ExperienceForm />));
    const title = screen.getByLabelText(new RegExp(`^${he.experiences.new.field_title}`));
    fireEvent.change(title, { target: { value: "הטקסט הראשון" } });
    await pass(1600);
    fireEvent.change(title, { target: { value: "הטקסט המתוקן" } });
    await pass(1600);
    await asked[1].answer({ status: "APPROVED" });
    await asked[0].answer({ status: "REJECTED", reason: "לא מתאים" });
    expect(screen.queryByText("לא מתאים")).toBeNull();
    expect(screen.getByRole("button", { name: he.experiences.new.submit_cta })).toBeEnabled();
  });

  it("Friday strip: the businesses of the town before never show under the new one", async () => {
    const asked = held(api.get);
    const row = (name) => ({ id: name, name, slug: name, images: [], categories: [] });
    const view = render(wrap(<FridayDeliveryStrip city="חיפה" />));
    view.rerender(wrap(<FridayDeliveryStrip city="אילת" />));
    await asked[1].answer([row("מאפיית אילת")]);
    await asked[0].answer([row("מאפיית חיפה")]);
    expect(view.container.textContent).toContain("מאפיית אילת");
    expect(view.container.textContent).not.toContain("מאפיית חיפה");
  });
});

it("the order card shows a product's new name when it was edited in the list above", async () => {
  api.get.mockResolvedValue({ data: [] });
  const list = (first) => [first, "חלה"].map((name, i) => ({ id: `p${i}`, name, position: i, group_id: null }));
  const view = render(wrap(<ProductOrganizer products={list("לחם")} onProductsChange={() => {}} />));
  fireEvent.click(screen.getByTestId("product-organizer-open"));
  await pass(0);
  view.rerender(wrap(<ProductOrganizer products={list("לחם כוסמין")} onProductsChange={() => {}} />));
  expect(within(screen.getAllByTestId("product-order-row")[0]).getByText("לחם כוסמין")).toBeInTheDocument();
});

describe("reads sent from a timer", () => {
  const CHECK = /if \([^;{]*(?:\blive\b|\balive\b|aborted|requestSeq|\bcurrent\b)/;
  // Not a read whose answer can go stale.
  const NOT_A_SEARCH = new Set(["app/[locale]/producer/[id]/components/ContactCard.jsx", "components/ShareSiteActions.jsx"]);
  const root = path.resolve(__dirname, "..");
  const files = execFileSync("git", ["grep", "-l", "setTimeout(async", "--", "app", "components", "hooks", "lib"], { cwd: root, encoding: "utf8" })
    .trim().split("\n").filter((file) => !NOT_A_SEARCH.has(file));

  it("finds them", () => expect(files.length).toBeGreaterThanOrEqual(5));

  it.each(files)("%s checks that the answer is still wanted", (file) => {
    const code = fs.readFileSync(path.join(root, file), "utf8");
    for (const part of code.split("setTimeout(async").slice(1)) {
      const afterRead = part.slice(part.indexOf("await "));
      expect(afterRead.slice(0, afterRead.search(/\}, [\w.]+\)/))).toMatch(CHECK);
    }
  });
});
