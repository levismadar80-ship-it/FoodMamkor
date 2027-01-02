/**
 * MEH-3576 — «ייצוא CSV» on the owner's sign-up list. Drives the real button
 * and reads the file the browser would save.
 *
 * Matrix: (0 / 1 / many) × (closed / open). Shown failing: drop the formula
 * guard, the BOM, the phone dash, or the 0-row condition → its case goes red.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import api from "@/lib/api";
import RegistrationsList from "@/components/RegistrationsList";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), patch: vi.fn() } }));

const HEAD = '"שם","טלפון","מייל","כמה אנשים","מצב ההרשמה"';
const row = (n, over = {}) => ({
  id: `r${n}`,
  name: `נועה ${n}`,
  phone: `050000000${n}`,
  email: `r${n}@example.com`,
  status: "registered",
  party_size: 1,
  ...over,
});

/** jsdom's Blob has no arrayBuffer(). */
const bytesOf = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });

let saved;
beforeEach(() => {
  vi.clearAllMocks();
  saved = [];
  URL.createObjectURL = vi.fn((blob) => {
    saved.push({ blob });
    return "blob:x";
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click() {
    saved.at(-1).name = this.download;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  delete URL.createObjectURL;
  delete URL.revokeObjectURL;
});

function openList(rows, { kind = "experiences", locale = "he", fails = false } = {}) {
  if (fails) api.get.mockRejectedValue(new Error("500"));
  else api.get.mockResolvedValue({ data: rows });
  render(
    <NextIntlClientProvider locale={locale} messages={locale === "he" ? he : en}>
      <RegistrationsList kind={kind} itemId="ex1" count={rows.length} />
    </NextIntlClientProvider>,
  );
  screen.getByTestId("registrations-list").open = true;
}

/** Tap the button; the saved file's name, whether it has a BOM, its lines. */
async function exportFile() {
  fireEvent.click(await screen.findByTestId("registrations-csv"));
  const bytes = await bytesOf(saved[0].blob);
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  return { name: saved[0].name, bom, lines: new TextDecoder().decode(bytes).split("\r\n") };
}

describe("registrations CSV", () => {
  it("closed: no button, nothing fetched", () => {
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <RegistrationsList kind="events" itemId="ex1" count={3} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("registrations-csv")).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("open × 0: no button", async () => {
    openList([]);
    await screen.findByTestId("registrations-empty");
    expect(screen.queryByTestId("registrations-csv")).toBeNull();
  });

  it("open × failed: no button", async () => {
    openList([row(1)], { fails: true });
    expect(await screen.findByText(he.registration.list.load_error)).toBeInTheDocument();
    expect(screen.queryByTestId("registrations-csv")).toBeNull();
  });

  it("open × 1: a Hebrew file Excel can read, named after the event", async () => {
    openList([row(1, { party_size: 3 })], { kind: "events" });
    expect(await screen.findByRole("button", { name: "ייצוא CSV" })).toBeInTheDocument();
    const file = await exportFile();
    expect(file.name).toBe("registrations-events-ex1.csv");
    expect(file.bom).toBe(true);
    expect(file.lines).toEqual([HEAD, '"נועה 1","050-000-0001","r1@example.com","3","פעילה"']);
  });

  it("a note shows in the list, and adds a column only when someone wrote one (MEH-4467)", async () => {
    openList([row(1, { note: "אלרגיה לאגוזים" }), row(2)]);
    expect(await screen.findAllByTestId("registration-note")).toHaveLength(1);
    expect(screen.getByTestId("registration-note")).toHaveTextContent("אלרגיה לאגוזים");
    const { lines } = await exportFile();
    expect(lines[0]).toBe(`${HEAD},"${he.registration.list.csv.note}"`);
    expect(lines.slice(1).map((l) => l.split(",").at(-1))).toEqual(['"אלרגיה לאגוזים"', '""']);
  });

  it("open × many: every status the list holds, cancelled included", async () => {
    openList([row(1), row(2, { status: "cancelled" }), row(3, { status: "waitlisted" }), row(4, { status: "interested" })]);
    const { lines } = await exportFile();
    expect(lines).toHaveLength(5);
    expect(lines.slice(1).map((l) => l.split('","').at(-1).slice(0, -1))).toEqual(["פעילה", "בוטלה", "ברשימת ההמתנה", "התעניינות, עוד בלי מועד"]);
  });

  it("the rows follow the screen: sign-ups, then the waitlist, then the interested", async () => {
    openList([row(1, { status: "interested" }), row(2, { status: "waitlisted" }), row(3), row(4, { status: "cancelled" })]);
    const { lines } = await exportFile();
    expect(lines.slice(1).map((l) => l.split(",")[0])).toEqual(['"נועה 3"', '"נועה 4"', '"נועה 2"', '"נועה 1"']);
  });

  it("a dated workshop: date and time columns, in the order on screen", async () => {
    openList([
      row(1, { session_date: null }),
      row(2, { session_date: "2027-01-20", session_time: "18:30:00" }),
      row(3, { session_date: "2027-01-13", session_time: "10:00:00" }),
    ]);
    const { lines } = await exportFile();
    expect(lines[0]).toBe(`"תאריך","שעה",${HEAD}`);
    expect(lines.slice(1).map((l) => l.split(",").slice(0, 3).join(","))).toEqual([
      '"2027-01-13","10:00","נועה 3"',
      '"2027-01-20","18:30","נועה 2"',
      '"","","נועה 1"',
    ]);
  });

  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "  =1+1", "\n=1"])("a name that starts a formula (%j) is text", async (name) => {
    openList([row(1, { name })]);
    fireEvent.click(await screen.findByTestId("registrations-csv"));
    const text = new TextDecoder().decode(await bytesOf(saved[0].blob));
    expect(text).toContain(`"'${name}"`);
  });

  it("a comma and quotes stay inside one cell", async () => {
    openList([row(1, { name: 'דנה, "הקטנה"' })]);
    const { lines } = await exportFile();
    expect(lines[1].startsWith('"דנה, ""הקטנה""",')).toBe(true);
  });

  it.each([
    ["0501234567", "050-123-4567"],
    ["+972501234567", "050-123-4567"],
    ["972501234567", "050-123-4567"],
    ["046543210", "04-6543210"],
    ["0731234567", "073-1234567"],
    ["+442071234567", "'+442071234567"],
  ])("phone %s is written %s, so no digit is lost", async (phone, cell) => {
    openList([row(1, { phone })]);
    const { lines } = await exportFile();
    expect(lines[1].split(",")[1]).toBe(`"${cell}"`);
  });

  it("English: the headers and statuses are English", async () => {
    openList([row(1)], { locale: "en" });
    const { lines } = await exportFile();
    expect(lines[0]).toBe('"Name","Phone","Email","How many people","Sign-up status"');
    expect(lines[1].endsWith('"Active"')).toBe(true);
  });
});
