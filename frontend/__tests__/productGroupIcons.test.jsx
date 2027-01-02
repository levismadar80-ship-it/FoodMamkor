/**
 * MEH-3055 (Sapir 28/12): an icon per product group, matched by its name,
 * changed or taken off by the owner. The 25 names are the live groups of
 * 28/12/2026.
 */
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";
import api from "@/lib/api";
import ProductOrganizer from "@/components/ProductOrganizer";
import ProductGroupChips from "@/components/public/ProductGroupChips";
import { GROUP_ICONS, NO_ICON, groupIcon, iconFromName, searchGroupIcons } from "@/lib/product-group-icons";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );

describe("the icon a name gets", () => {
  it.each([
    ["גרנולות", "bowl"], ["שקדים", "nuts"], ["מיקסים ופיצוחים", "nuts"], ["מארזים", "package"],
    ["טמפה טבעי", "soy"], ["טמפה ברטבים", "warm-bowl"], ["עוגות", "cake"], ["מאפינס וקינוחי כוסות", "muffin"],
    ["עוגיות ומאפים", "cookie"], ["קינוחים מתוקים", "dessert-cup"], ["שמן זית", "oil"], ["דבש", "honey"],
    ["יין", "wine"], ["זעתר וחליטות", "leaf"], ["סדנאות", "workshop"], ["עוגות מעוצבות לאירועים", "cake"],
    ["פסים ורולדות", "roulade"], ["קינוחים אישיים ומארזים", "muffin"], ["קינוחי כוסות", "dessert-cup"],
    ["קינוחי פירות", "cherries"], ["מיני פירות - קראנץ'", "apple"], ["מגשי קינוחי פירות", "tray"],
    ["מארזי פיקניק מובנים", "basket"],
  ])("%s → %s", (name, icon) => expect(iconFromName(name)).toBe(icon));

  // What the businesses in the leads sheet sell (28/12/2026), as an owner would name a group.
  it.each([
    ["פטריות מאכל", "mushroom"], ["ענבים", "grapes"], ["פירות הדר", "orange"], ["אבוקדו", "avocado"], ["תמרים", "dates"], ["תמרי מג'הול", "dates"],
    ["תותים", "strawberry"], ["פירות יער", "strawberry"], ["אבטיחים", "watermelon"], ["עגבניות שרי", "tomato"], ["דלעות", "pumpkin"], ["חלב", "milk"],
    ["מחלבה", "cheese"], ["קרואסונים", "croissant"], ["סופגניות", "donut"], ["קובה", "dumpling"], ["ראמן יפני", "noodles"], ["פסטה טרייה", "pasta"],
    ["נקניקים", "sausage"], ["זיתים", "olives"], ["ליקר לימונים", "spirits"], ["ערק ותזקיקים", "spirits"], ["נרות", "candle"], ["ללא גלוטן", "gluten-free"],
    ["לחמים ללא גלוטן", "bread"], ["חטיפים", "snack"], ["ממתקים", "candy"], ["ג'חנון ומאפים", "bread"], ["קונדיטוריה", "cake"], ["קימצ'י ומותססים", "jar"],
    ["לימונדה", "drink"], ["בייגלה", "pretzel"], ["בייגלים", "bread"],
  ])("from the sheet: %s → %s", (name, icon) => expect(iconFromName(name)).toBe(icon));

  it.each([["קליית פיצוחים", "nuts"], ["קליית קפה", "coffee"], ["בציר 2026", "wine"]])("roast and vintage: %s → %s", (name, icon) =>
    expect(iconFromName(name)).toBe(icon));
  it("what is inside wins over how it is packed", () => expect(iconFromName("מארזי דבש")).toBe("honey"));

  it.each(["תהליך", "הדגמות", "עוד דברים", "כללי", "מלח", "", "Specials"])("«%s» gets none: part of a word is no match", (name) =>
    expect(iconFromName(name)).toBeNull());

  it("the owner's pick wins, «none» is none, an unknown id falls back to the name", () => {
    expect(groupIcon({ name: "דבש", icon: "gift" })).toBe("gift");
    expect(groupIcon({ name: "דבש", icon: NO_ICON })).toBeNull();
    expect(groupIcon({ name: "דבש", icon: "from-the-future" })).toBe("honey");
  });
});

describe("the search in the picker", () => {
  const names = he.settings.products.organize.group_icons;
  const find = (query, from = names) => searchGroupIcons(query, (id) => from[id]).map((icon) => icon.id);
  it.each([
    ["דבש", ["honey"]], ["ריבה", ["jar"]], ["ירקות", ["carrot", "tomato", "eggplant", "onion", "corn", "pumpkin"]], ["כובע", ["workshop"]], ["סדנת בישול", ["workshop"]],
    ["עוגת שוקולד", ["cake", "chocolate"]], ["פלפלים", ["pepper"]], ["שמן זית", ["oil", "olives"]], ["אופניים", []],
    // By meaning, which the names alone do not hold.
    ["שבת", ["bread", "pot", "wine", "flower", "candle"]], ["לשבת", ["bread", "pot", "wine", "flower", "candle"]], ["טבעוני", ["apple", "avocado", "carrot", "mushroom", "leaf", "soy"]],
    ["יום הולדת", ["cake", "gift"]], ["על האש", ["eggplant", "meat", "sausage"]], ["קר", ["ice-cream", "watermelon", "bowl", "drink"]],
  ])("%s → %j", (query, ids) => expect(find(query)).toEqual(ids));
  it("a word of meaning never chooses a group's icon by itself", () => {
    for (const name of ["שבת", "טבעוני", "יום הולדת"]) expect(iconFromName(name)).toBeNull();
  });
  it("empty or only spaces keeps them all", () => {
    for (const query of ["", "  "]) expect(find(query)).toHaveLength(GROUP_ICONS.length);
  });
  it("vowel marks do not split the word", () => expect(find("לֶחֶם")).toEqual(find("לחם")));
  it("finds an English plural", () => expect(find("cakes", en.settings.products.organize.group_icons)).toEqual(["cake"]));
  it("finds by the English name, in any case", () => expect(find("CAKE", en.settings.products.organize.group_icons)).toEqual(["cake"]));
  it("every icon is found by its own name", () => {
    for (const { id } of GROUP_ICONS) expect(find(names[id])).toContain(id);
  });
});

it("every icon has a drawing, a Hebrew and an English name, and an id the server takes", () => {
  const sprite = readFileSync("public/icons/product-groups.svg", "utf8");
  const drawn = [...sprite.matchAll(/<symbol id="([^"]+)"[^>]*>(.*?)<\/symbol>/g)].filter((m) => m[2].includes("<path") || m[2].includes("<circle")).map((m) => m[1]);
  const ids = GROUP_ICONS.map((i) => i.id);
  expect(drawn).toEqual(ids);
  for (const messages of [he, en]) expect(Object.keys(messages.settings.products.organize.group_icons)).toEqual(ids);
  for (const id of [...ids, NO_ICON]) expect(id).toMatch(/^[a-z][a-z-]{1,29}$/);
});

it("the shop's chips: an icon beside a name that has one, the name alone otherwise, none on «הכל»", () => {
  wrap(<ProductGroupChips groups={[{ id: "1", name: "דבש" }, { id: "2", name: "כללי" }, { id: "3", name: "לחמים", icon: NO_ICON }]} withUngrouped={false} active={null} onChange={() => {}} />);
  const icons = screen.getAllByTestId("product-group-chip").map((c) => within(c).queryByTestId("group-icon")?.getAttribute("data-icon") ?? null);
  expect(icons).toEqual([null, "honey", null, null]);
  expect(screen.getByRole("button", { name: "דבש" })).toBeInTheDocument();
});

describe("in the dashboard", () => {
  const PRODUCTS = [{ id: "a", name: "חלה", group_id: "g1" }, { id: "b", name: "דבש פרחים", group_id: "g2" }];
  const open = async (groups) => {
    api.get.mockResolvedValue({ data: groups });
    // As the server does: what a group is sent without, it keeps.
    let kept = groups;
    api.put.mockImplementation(async (_url, body) => ({ data: (kept = body.groups.map((g, i) => ({ ...kept.find((k) => k.id === g.id), id: `new${i}`, ...g }))) }));
    wrap(<ProductOrganizer products={PRODUCTS} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("product-organizer-open"));
    return screen.findAllByTestId("product-group-row");
  };
  const sent = () => api.put.mock.calls.at(-1)[1].groups;
  beforeEach(() => vi.clearAllMocks());

  it("closed until asked; a pick is saved for that group only and closes the set", async () => {
    const rows = await open([{ id: "g1", name: "לחמים" }, { id: "g2", name: "דבש" }]);
    expect(screen.queryByTestId("product-group-icons")).toBeNull();
    fireEvent.click(within(rows[1]).getByTestId("product-group-icon-open"));
    expect(screen.getByRole("button", { name: "חלת דבש", pressed: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "קופסת מתנה" }));
    await waitFor(() => expect(sent()).toEqual([{ id: "g1", name: "לחמים" }, { id: "g2", name: "דבש", icon: "gift" }]));
    await waitFor(() => expect(screen.queryByTestId("product-group-icons")).toBeNull());
  });

  it("the search: many, one and none, open; cleared it shows them all again; a found icon is picked", async () => {
    const rows = await open([{ id: "g1", name: "כללי" }]);
    fireEvent.click(within(rows[0]).getByTestId("product-group-icon-open"));
    const field = screen.getByRole("searchbox", { name: "חיפוש אייקון" });
    expect(field).not.toHaveFocus();
    const type = (value) => fireEvent.change(field, { target: { value } });
    const status = screen.getByTestId("product-group-icon-status");
    type("אופניים");
    expect(screen.queryAllByTestId("product-group-icon")).toHaveLength(0);
    expect(status).toHaveTextContent("אין אייקון שמתאים ל\"אופניים\".");
    expect(screen.getByTestId("product-group-icon-none")).toBeInTheDocument();
    type("");
    expect(screen.getAllByTestId("product-group-icon")).toHaveLength(GROUP_ICONS.length);
    expect(status).toBeEmptyDOMElement();
    type("עוגת שוקולד");
    expect(status).toHaveTextContent("נמצאו שני אייקונים");
    type("ריבה");
    expect(status).toHaveTextContent("נמצא אייקון אחד");
    fireEvent.click(screen.getByTestId("product-group-icon"));
    await waitFor(() => expect(sent()).toEqual([{ id: "g1", name: "כללי", icon: "jar" }]));
  });

  it("«בלי אייקון» on one group", async () => {
    const rows = await open([{ id: "g1", name: "לחמים" }]);
    fireEvent.click(within(rows[0]).getByTestId("product-group-icon-open"));
    fireEvent.click(screen.getByTestId("product-group-icon-none"));
    await waitFor(() => expect(sent()).toEqual([{ id: "g1", name: "לחמים", icon: NO_ICON }]));
  });

  it("one button hides them all, shows them again, and a group added while hidden has none", async () => {
    await open([{ id: "g1", name: "לחמים" }, { id: "g2", name: "דבש" }]);
    fireEvent.click(screen.getByTestId("product-group-icons-toggle"));
    await waitFor(() => expect(sent().map((g) => g.icon)).toEqual([NO_ICON, NO_ICON]));
    await waitFor(() => expect(screen.getByTestId("product-group-icons-toggle")).toHaveTextContent("הצגת האייקונים בחנות"));
    fireEvent.change(screen.getByTestId("product-group-new"), { target: { value: "עוגות" } });
    fireEvent.click(screen.getByTestId("product-group-add"));
    await waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual({ name: "עוגות", icon: NO_ICON });
    await waitFor(() => expect(screen.getAllByTestId("product-group-row")).toHaveLength(3));
    fireEvent.click(screen.getByTestId("product-group-icons-toggle"));
    await waitFor(() => expect(sent().map((g) => g.icon)).toEqual([null, null, null]));
  });

  it("no groups: nothing about icons on the screen", async () => {
    api.get.mockResolvedValue({ data: [] });
    wrap(<ProductOrganizer products={PRODUCTS} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("product-organizer-open"));
    await screen.findByTestId("product-groups-empty");
    expect(screen.queryByTestId("product-group-icons-toggle")).toBeNull();
  });
});
