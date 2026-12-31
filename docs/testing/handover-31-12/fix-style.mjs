#!/usr/bin/env node
// Fixes the style findings that waiting PRs add, on whatever tree it is given.
//   node fix-style.mjs <repo root> [--check]
// Every edit is an exact replacement and runs only where its old text stands, so
// it is safe on one PR, on a joined tree, and a second time. --check writes nothing.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const T = "frontend/__tests__/";
const LINK_IMPORT = `(await import("./helpers/plain-link")).PlainLink`;
const STORED = { [`${T}helpers/stored.js`]: `/** What the code under test left in the browser's storage under \`key\`, or null. @param {string} key */
// eslint-disable-next-line no-restricted-syntax -- a test reading back what was saved draws nothing, so no page can move
export const stored = (key) => localStorage.getItem(key);
` };

/** @type {{ file: string, wants?: string, creates?: Record<string, string>, edits: [string, string][] }[]} */
export const FIXES = [
  // One Link for every test, instead of an <a> written again in each.
  ...["AdminRequests", "BillingNotices", "ButtonPlacement", "HomeSeasonalNow", "ServerListsNoneOneMany", "ProductPriceFilter"].map((name) => ({
    file: `${T}${name}.test.jsx`,
    edits: /** @type {[string, string][]} */ ([
      `Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>`,
      `Link: ({ href, children, prefetch: _prefetch, ...rest }) => <a href={href} {...rest}>{children}</a>`,
      `Link: ({ href, children }) => <a href={String(href)}>{children}</a>`,
      `Link: ({ children, href }) => <a href={href}>{children}</a>`,
    ].flatMap((old) => [
      [`vi.mock("@/i18n/navigation", () => ({ ${old}`, `vi.mock("@/i18n/navigation", async () => ({ Link: ${LINK_IMPORT}`],
      [`vi.mock("@/i18n/navigation", () => ({\n  ${old}`, `vi.mock("@/i18n/navigation", async () => ({\n  Link: ${LINK_IMPORT}`],
    ])),
  })),
  // Found the way a person finds it: by role, label or words.
  { file: `${T}AdminBusinessExperiences.test.jsx`, edits: [[`document.getElementById("experience-owner-consent")`, `screen.getByRole("checkbox", { name: he.admin.business_experiences.consent_label })`]] },
  { file: `${T}AlcoholMark.test.jsx`, edits: [[`document.getElementById("new-product-name")`, `screen.getByLabelText(new RegExp(\`^\${F.name_label}\`))`]] },
  { file: `${T}LateAnswers.test.jsx`, edits: [[`document.getElementById("experience-title")`, `screen.getByLabelText(new RegExp(\`^\${he.experiences.new.field_title}\`))`]] },
  { file: `${T}ProductVariantsField.test.jsx`, edits: [["const costOf = (i) => document.getElementById(`product-${P}-variant-cost-${i}`);", `const costOf = (i) => screen.queryAllByLabelText("cost_label")[i] ?? null;`]] },
  { file: `${T}CategoryRequestModal.test.jsx`, edits: [[
    `{ target: { value: "خبز" } });\n    await act(async () => {\n      fireEvent.submit(screen.getByRole("dialog").querySelector("form"));\n    });\n    expect(apiPostSpy).toHaveBeenCalledWith("/category-requests", expect.objectContaining({ requested_name: "خبز" }));`,
    `{ target: { value: "خبز" } });\n    fireEvent.click(screen.getByRole("button", { name: "שלחי בקשה" }));\n    await waitFor(() => expect(apiPostSpy).toHaveBeenCalledWith("/category-requests", expect.objectContaining({ requested_name: "خبز" })));`,
  ]] },
  { file: `${T}RegistrationCta.test.jsx`, edits: [[`    expect(document.querySelector("a, button")).toBeNull();`, `    expect(screen.queryByRole("link")).toBeNull();\n    expect(screen.queryByRole("button")).toBeNull();`]] },
  { file: `${T}OrderProblemHelp.test.jsx`, edits: [
    [`expect(row.querySelector("summary").textContent).toContain(P.toggle);`, `expect(within(row).getByText(P.toggle)).toBeVisible();`],
    [`fireEvent.click(panel.querySelector("summary"));`, `fireEvent.click(within(panel).getByText(P.toggle));`],
  ] },
  { file: `${T}SellerDetails.test.jsx`, edits: [[`fireEvent.click(box.querySelector("summary"));`, `fireEvent.click(screen.getByText("פרטי המוכר"));`]] },
  { file: `${T}OrderParcel.test.jsx`, edits: [
    [`const submit = (dialog) => fireEvent.submit(dialog.closest("form") ?? dialog.querySelector("form"));`, `const submit = (dialog) => fireEvent.click(within(dialog).getAllByRole("button").find((button) => button.type === "submit"));`],
    // The helper asserts, so its name says so (vitest/expect-expect).
    [`  const after = (first, second) => expect(`, `  const expectAfter = (first, second) => expect(`],
    [`    after("`, `    expectAfter("`],
  ] },
  { file: `${T}NavRegistryParity.test.jsx`, edits: [[
    `    const { container } = render(<Header />);\n    expect(container.querySelectorAll('[data-testid="nav-link-pending"]')).toHaveLength(0);`,
    `    render(<Header />);\n    expect(screen.queryAllByTestId("nav-link-pending")).toHaveLength(0);`,
  ]] },
  { file: `${T}HoursRowOneLine.test.jsx`, edits: [
    [`    for (const el of closed) {\n      const day = el.parentElement.querySelector("label");`, `    const days = screen.getAllByRole("checkbox");\n    expect(days).toHaveLength(7);\n    for (const [i, el] of closed.entries()) {\n      const [day] = days[i].labels;`],
  ] },
  { file: `${T}ServerListsNoneOneMany.test.jsx`, edits: [
    [`[...view.container.querySelectorAll("*:not(script)")].filter((el) => el.children.length === 0 && el.textContent.trim()).map((el) => el.textContent.trim())`, `view.queryAllByText(/\\S/).map((el) => getNodeText(el).trim())`],
  ] },
  // A part with no role and no words of its own: a test id on the part (Testing Library, «Priority»).
  { file: `${T}AdminSocialPostsPage.test.jsx`, edits: [[
    `    const approve = await screen.findByRole("button", { name: he.admin.social_posts.actions.approve });\n    const actions = /** @type {HTMLElement} */ (approve.parentElement);`,
    `    const actions = await screen.findByTestId("social-post-actions");\n    expect(within(actions).getByRole("button", { name: he.admin.social_posts.actions.approve })).toBeVisible();`,
  ]] },
  { file: "frontend/app/[locale]/admin/social-posts/page.jsx", edits: [[`<div className="flex flex-col gap-2">\n                              <ApproveButton`, `<div className="flex flex-col gap-2" data-testid="social-post-actions">\n                              <ApproveButton`]] },
  { file: `${T}BottomNav.test.jsx`, edits: [
    [`    const { container } = render(<BottomNav />);\n    // The finger's code comes after the page.`, `    render(<BottomNav />);\n    // The finger's code comes after the page.`],
    [`container.querySelector("[data-bottom-nav-pill]")`, `screen.getByTestId("bottom-nav-pill")`],
  ] },
  { file: "frontend/components/BottomNav.jsx", edits: [[`<FloatingShape ref={bar} data-bottom-nav-pill="" data-held=`, `<FloatingShape ref={bar} data-bottom-nav-pill="" data-testid="bottom-nav-pill" data-held=`]] },
  { file: `${T}DiscoverySearchBarSavedCity.test.jsx`, edits: [
    [`place.querySelector("[data-city-arrow]")`, `within(place).getByTestId("city-arrow")`],
    [`screen.getByTestId("place").querySelector("[data-city-arrow]")`, `screen.queryByTestId("city-arrow")`],
  ] },
  { file: "frontend/components/DiscoverySearchBar.jsx", edits: [[`data-city-arrow=""`, `data-testid="city-arrow"`]] },
  { file: `${T}EmptyPageBusinesses.test.jsx`, edits: [[`screen.getByTestId("empty-page-all").parentElement`, `screen.getByTestId("empty-page-foot")`]] },
  { file: "frontend/components/EmptyPageBusinesses.jsx", edits: [[`<div className={room ? "mt-7 flex justify-center" : "flex"}>`, `<div className={room ? "mt-7 flex justify-center" : "flex"} data-testid="empty-page-foot">`]] },
  { file: `${T}HomeRecentlyViewedTop.test.jsx`, edits: [[`const line = text.parentElement;`, `const [line] = screen.getAllByTestId("strip-card-name");\n    expect(line).toContainElement(text);`]] },
  { file: "frontend/components/ProducerStrip.jsx", edits: [["<p className={`${STRIP_CARD_NAME} text-text`}>", "<p className={`${STRIP_CARD_NAME} text-text`} data-testid=\"strip-card-name\">"]] },
  { file: `${T}JoinStepNumerals.test.jsx`, edits: [
    [`expect(link.querySelector("svg")).not.toBeNull();`, `expect(within(link).getByTestId("join-hero-import-arrow")).toBeInTheDocument();`],
    [`expect(link.querySelector(".underline")).toBeNull();`, `expect(within(link).getByText("import_link")).not.toHaveClass("underline");`],
  ] },
  { file: "frontend/app/[locale]/join/page.js", edits: [[`<span>{t("import_link")}</span>\n            <ArrowRight size={14} `, `<span>{t("import_link")}</span>\n            <ArrowRight data-testid="join-hero-import-arrow" size={14} `]] },
  { file: `${T}RescueSectionItems.test.jsx`, edits: [
    [`    const card = await screen.findByTestId("rescue-section-card");\n    expect(screen.queryByTestId("rescue-section-typical")).toBeNull();\n    const words = screen.getByTestId("rescue-section-address").parentElement;\n    const arrow = card.querySelector("svg.text-primary");\n    expect(arrow).toBeTruthy();\n    expect(words.contains(arrow)).toBe(false);\n    expect(words.nextElementSibling).toBe(arrow);`,
      `    const card = await screen.findByTestId("rescue-section-card");\n    expect(screen.queryByTestId("rescue-section-typical")).toBeNull();\n    // On a row of its own the arrow came first; beside the address it comes after it.\n    const address = screen.getByTestId("rescue-section-address");\n    const arrow = within(card).getByTestId("rescue-section-arrow");\n    expect(address).not.toContainElement(arrow);\n    expect(address.compareDocumentPosition(arrow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();`],
  ] },
  { file: "frontend/components/rescue/RescueSection.jsx", edits: [[`trailing={<CaretLeft size={20} aria-hidden="true"`, `trailing={<CaretLeft data-testid="rescue-section-arrow" size={20} aria-hidden="true"`]] },
  { file: `${T}StoriesRender.test.jsx`, edits: [
    [`    const { container } = render(<NextIntl`, `    render(<NextIntl`],
    [`[...container.querySelectorAll("[data-state] > div, [data-ground]"), ...screen.queryAllByRole("dialog")]`, `[...screen.queryAllByTestId("story-part"), ...screen.queryAllByRole("dialog")]`],
  ] },
  { file: "frontend/stories/_rows.jsx", edits: [[`<div style={{ width: "100%" }}>{part}</div>`, `<div data-testid="story-part" style={{ width: "100%" }}>{part}</div>`]] },
  { file: "frontend/stories/_dark.jsx", edits: [[`<div data-ground="dark" style`, `<div data-ground="dark" data-testid="story-part" style`]] },
  // One reader of the browser's storage for every test.
  { file: `${T}BusinessListBar.test.jsx`, creates: STORED, edits: [
    [`expect(localStorage.getItem(CARD_VIEW_KEY)).toBeNull();`, `expect(stored(CARD_VIEW_KEY)).toBeNull();`],
    [`[...screen.getByTestId("card-photo-dots").children].map(`, `screen.getAllByTestId("card-photo-dot").map(`],
  ] },
  { file: "frontend/components/CardPhotoSwipe.jsx", edits: [[`<span key={url} className={\`size-1.5 rounded-full`, `<span key={url} data-testid="card-photo-dot" className={\`size-1.5 rounded-full`]] },
  { file: `${T}OrderCartSaved.test.jsx`, creates: STORED, edits: [["expect(JSON.parse(localStorage.getItem(`meh_cart_${SHOP}`)).at).toBe(at);", "expect(JSON.parse(stored(`meh_cart_${SHOP}`)).at).toBe(at);"]] },
  { file: `${T}OrderSheet.test.jsx`, creates: STORED, edits: [["expect(localStorage.getItem(`meh_cart_${PRODUCER}`)).not.toBeNull();", "expect(stored(`meh_cart_${PRODUCER}`)).not.toBeNull();"]] },
  // The rest, each for its own reason.
  { file: `${T}HomeGridSurprise.test.jsx`, edits: [[`    if (n > 8) expect(follows(row(), cards()[8])).toBe(true);`, `    expect(cards().slice(8).every((card) => follows(row(), card))).toBe(true);`]] },
  { file: `${T}ManualOrder.test.jsx`, edits: [[
    `    fireEvent.change(hour, { target: { value: "17" } });\n    await act(async () => {\n      fireEvent.submit(screen.getByTestId("order-sheet-send").closest("form"));\n    });`,
    `    fireEvent.change(hour, { target: { value: "17" } });\n    // A click, not a submit event: the browser refuses it while a required field is empty.\n    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "יוסי" } });\n    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "050-1234567" } });\n    fireEvent.click(screen.getByTestId("order-sheet-send"));\n    await waitFor(() => expect(push).toHaveBeenCalledWith("/producer/dashboard/orders"));`,
  ]] },
  { file: `${T}ProductSheetEnlarge.test.jsx`, edits: [[
    `vi.mock("@/components/LazyLightbox", () => ({\n  default: ({ images, onClose }) => (\n    <button type="button" data-testid="viewer" data-src={images[0]} onClick={onClose}>x</button>\n  ),\n}));`,
    `vi.mock("@/components/LazyLightbox", async () => {\n  const { default: Button } = await import("@/components/ui/Button");\n  return { default: ({ images, onClose }) => <Button data-testid="viewer" data-src={images[0]} onClick={onClose}>x</Button> };\n});`,
  ]] },
  { file: `${T}ButtonPlacement.test.jsx`, edits: [["<button type=\"button\" onClick={() => removed.remove(i)}>{`הסרה ${row.id}`}</button>", "<Button onClick={() => removed.remove(i)}>{`הסרה ${row.id}`}</Button>"]] },
  { file: `${T}DesignSystemLintRules.test.js`, edits: [
    [`import { CONFIG, render, tally } from "../../scripts/qa/most-overridden.mjs";`, `import { CONFIG, render as writeTable, tally } from "../../scripts/qa/most-overridden.mjs";`],
    [`const table = render(counts);`, `const table = writeTable(counts);`],
  ] },
  { file: `${T}HomeSectionOrderAdr.test.js`, edits: [["renderedOrder", "drawnOrder"]] },
  { file: `${T}TextFactsMatchCode.test.js`, edits: [["${n.toLocaleString(\"en-US\")}", "${numberFormat(\"en-US\").format(n)}"]] },
  { file: "frontend/components/dashboard/CostCalculator.jsx", edits: [
    [`shekelsPlain(Math.round(shekels * AGOROT))`, `shekelsPlain(shekelsToAgorot(shekels))`],
    [`const AGOROT = 100;\n`, ``],
    [`import { shekelsPlain } from "@/lib/product-orders"; // REUSES: how the cost fields write an amount`, `import { shekelsPlain } from "@/lib/product-orders"; // REUSES: how the cost fields write an amount\nimport { shekelsToAgorot } from "@/lib/money";`],
  ] },
  { file: "frontend/lib/product-weekdays.js", wants: "frontend/i18n/languages.js", edits: [
    [`const oneMonth = locale === "he" && `, `const oneMonth = isDefaultLocale(locale) && `],
  ] },
];

const line = (text) => (code) => {
  const last = [...code.matchAll(/^import [^;]*? from "[^"]+";[^\n]*$/gm)].at(-1);
  return `${code.slice(0, last.index + last[0].length)}\n${text}${code.slice(last.index + last[0].length)}`;
};
/** Into the file's own import from that place, or one of its own. */
const addTo = (from, name) => (code) => {
  const next = code.replace(new RegExp(`import \\{ ([^}]*?),? \\} from "${from}";`), (_, had) => `import { ${had}, ${name} } from "${from}";`);
  return next === code ? line(`import { ${name} } from "${from}";`)(code) : next;
};
const RTL = "@testing-library/react";
/** Names an edit brought in, and the import each one needs. @type {[string, RegExp, (code: string) => string][]} */
const IMPORTS = [
  ["within", /\bwithin\(/, addTo(RTL, "within")],
  ["getNodeText", /\bgetNodeText\(/, addTo(RTL, "getNodeText")],
  ["screen", /\bscreen\./, addTo(RTL, "screen")],
  ["waitFor", /\bwaitFor\(/, addTo(RTL, "waitFor")],
  ["stored", /\bstored\(/, line(`import { stored } from "./helpers/stored";`)],
  ["Button", /<Button on/, line(`import Button from "@/components/ui/Button";`)],
  ["numberFormat", /\bnumberFormat\(/, line(`import { numberFormat } from "../lib/intl-cache";`)],
  ["isDefaultLocale", /\bisDefaultLocale\(/, line(`import { isDefaultLocale } from "@/i18n/languages";`)],
];
const imported = (code, name) => [...code.matchAll(/^import ([^;]*?) from "/gm)].some(([, names]) => new RegExp(`\\b${name}\\b`).test(names));

/** Imports a merge or an edit left with no reader. @type {[string, string, string][]} */
const UNUSED = [
  ["frontend/components/MapBottomSheet.jsx", "Pressable", `import Pressable from "@/components/ui/Pressable";\n`],
  ["frontend/components/admin/tagged-story-draw.js", "SIGN_Y", ` SIGN_Y,`],
];

/** @param {string} file @param {string} code */
export function fix(file, code) {
  let next = code;
  for (const one of FIXES.filter((f) => f.file === file)) for (const [from, to] of one.edits) if (!to || !next.includes(to)) next = next.split(from).join(to);
  if (next !== code) for (const [name, use, add] of IMPORTS) if (use.test(next) && !imported(next, name)) next = add(next);
  for (const [where, name, text] of UNUSED) if (where === file && next.match(new RegExp(`\\b${name}\\b`, "g"))?.length <= (text.startsWith("import") ? 2 : 1)) next = next.replace(text, "");
  return next;
}
export const FILES = [...new Set([...FIXES.map((f) => f.file), ...UNUSED.map(([f]) => f)])];
export const created = (file) => Object.entries(FIXES.find((f) => f.file === file && f.creates)?.creates ?? {});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.argv[2], check = process.argv.includes("--check");
  let n = 0;
  for (const file of FILES) {
    const at = join(root, file);
    if (!existsSync(at)) continue;
    // An older PR alone, without the file the fix leans on: it is there once joined.
    if (FIXES.some((f) => f.file === file && f.wants && !existsSync(join(root, f.wants)))) continue;
    const old = readFileSync(at, "utf8"), next = fix(file, old);
    if (next === old) continue;
    n++; console.log(file);
    if (check) continue;
    writeFileSync(at, next);
    for (const [extra, text] of created(file)) if (!existsSync(join(root, extra))) writeFileSync(join(root, extra), text);
  }
  console.log(`${n} file(s) ${check ? "would change" : "changed"}`);
}
