/**
 * MEH-3829 — the local `design-system` ESLint rules (eslint-rules/design-system.mjs).
 *
 * Runs each rule through ESLint (Linter) on JSX it must report and JSX it
 * must leave alone, then lints two real files through the repo's own config:
 * one owner in components/ui/ (exempt) and one page component (counted).
 */
import { describe, it, expect } from "vitest";
import { Linter, ESLint } from "eslint";
import path from "node:path";
import plugin from "../eslint-rules/design-system.mjs";

// RuleTester asserts with node:assert, which vitest's requireAssertions does
// not count; the same check is written here with expect.
const linter = new Linter();
const LANG = { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } };
const tester = {
  run(name, ruleDef, { valid, invalid }) {
    const ids = (code) =>
      linter
        .verify(code, [{ languageOptions: LANG, plugins: { ds: { rules: { r: ruleDef } } }, rules: { "ds/r": "error" } }])
        .map((m) => m.messageId || `fatal: ${m.message}`);
    describe(name, () => {
      for (const code of valid) it(`leaves alone: ${code}`, () => expect(ids(code)).toEqual([]));
      for (const c of invalid) it(`reports: ${c.code}`, () => expect(ids(c.code)).toEqual(c.errors.map((e) => e.messageId)));
    });
  },
};
const rule = (name) => plugin.rules[name];
const bad = (code, messageId = "raw") => ({ code, errors: [{ messageId }] });

tester.run("no-html-button", rule("no-html-button"), {
  valid: ["<Button>שמירה</Button>", "<ButtonSpinner />"],
  invalid: [bad("<button onClick={f}>שמירה</button>")],
});

tester.run("no-html-select / textarea", rule("no-html-select"), {
  valid: ["<Select label='עיר' />"],
  invalid: [bad("<select><option>א</option></select>")],
});
tester.run("no-html-textarea", rule("no-html-textarea"), {
  valid: ["<Textarea label='הערה' />"],
  invalid: [bad("<textarea />")],
});

tester.run("no-html-checkbox", rule("no-html-checkbox"), {
  valid: ["<input type='text' />", "<input type='radio' />", "<Switch checked />"],
  invalid: [bad("<input type='checkbox' />"), bad('<input type={"checkbox"} />')],
});
tester.run("no-html-radio", rule("no-html-radio"), {
  valid: ["<input type='checkbox' />"],
  invalid: [bad("<input type='radio' name='a' />")],
});

// The shapes the ten screens used before ui/StatePill.
tester.run("no-html-status-pill", rule("no-html-status-pill"), {
  valid: [
    "<StatePill tone='success'>אושר</StatePill>",
    "<span className='rounded-full px-2 text-xs bg-surface text-text'>פירות</span>",
    "<span className='h-2 w-2 rounded-full bg-warning-500' />",
    "<div className='rounded-md bg-danger-50 p-3 text-sm'>שגיאה</div>",
  ],
  invalid: [
    bad("<span className='text-xs px-2 py-0.5 rounded-full bg-danger-100 text-danger-700'>נכשל</span>", "hand"),
    bad("<span className={`text-xs px-2 rounded-full ${STATUS_COLORS[row.status]}`}>{x}</span>", "hand"),
    bad("<span className='text-2xs px-2 rounded-md bg-green-50 text-primary'>פעיל</span>", "hand"),
    bad("<span className={`px-2 rounded-full ${STATUS_STYLE[row.status]}`}>{x}</span>", "hand"),
    bad("<span className={`text-xs border px-2 rounded-full ${cls}`}>{x}</span>", "hand"),
    bad("<span className={`text-xs px-2 rounded-full ${cls || 'bg-background-alt'}`}>{x}</span>", "hand"),
  ],
});

tester.run("no-html-heading", rule("no-html-heading"), {
  valid: ["<Heading level={2}>א</Heading>", "<h4>א</h4>"],
  invalid: [bad("<h1>א</h1>"), bad("<h2>א</h2>"), bad("<h3>א</h3>")],
});

tester.run("no-html-table", rule("no-html-table"), {
  valid: ["<DataTable columns={['א']}><tbody /></DataTable>"],
  invalid: [bad("<table><tbody /></table>")],
});

// MEH-3955: a native time field shows AM/PM on a phone set to English.
tester.run("no-html-time", rule("no-html-time"), {
  valid: ["<Input type='date' />", "<input type='text' />", "<TimeOfDaySelect value='09:00' />"],
  invalid: [bad("<input type='time' />"), bad("<Input type=\"time\" />"), bad("<Input type={'datetime-local'} />"), bad('<input type={"time"} />'), bad("<input type='TIME' />")],
});

// A native date field shows the phone's own format and picker; ui/DateField owns dates.
tester.run("no-html-date", rule("no-html-date"), {
  valid: ["<DateField value='2026-12-17' onChange={f} />", "<input type='time' />", "<Input type='datetime-local' />"],
  invalid: [bad("<input type='date' />"), bad("<Input type=\"date\" />"), bad("<Input type={'date'} />"), bad("<input type='DATE' />")],
});

tester.run("no-html-anchor", rule("no-html-anchor"), {
  valid: ["<Link href='/'>בית</Link>"],
  invalid: [bad("<a href='https://x.example'>x</a>")],
});

// MEH-4474: a colour in the style prop. The holiday card's real shape
// (app/[locale]/producer/dashboard/page.js) is the anchored case.
tester.run("no-raw-color-style", rule("no-raw-color-style"), {
  valid: [
    "<div style={{ width: 10 }} />",
    "<div style={{ color: 'var(--color-primary)' }} />",
    "<div style={{ backgroundColor: `var(--tint)`, borderColor: 'transparent' }} />",
    "<div style={{ color: 'currentColor', fill: 'none' }} />",
    "<div style={{ backgroundColor: 'rgb(var(--color-border))', color: 'rgb(var(--color-text) / 0.5)' }} />",
    "<div style={{ color: on ? 'var(--a)' : 'inherit' }} />",
    "<div style={{ color: on ? 'var(--a)' : undefined, fill: on && 'var(--a)' }} />",
    "<div style={{ color: COLOR.primary, borderColor: COLOR['surface-warm'], stroke: 'url(#grad)' }} />",
    "<div style={on ? { color: 'var(--a)' } : undefined} />",
    "<path style={{ fill: `var(--seed, ${fallback})` }} />",
    "<div style={{ [key]: x }} />",
    "<div style={styles} />",
  ],
  invalid: [
    { code: "<div style={{ backgroundColor: h.color + '15' }} />", errors: [{ messageId: "raw" }] },
    { code: "<div style={{ color: '#2e6853' }} />", errors: [{ messageId: "raw" }] },
    { code: "<div style={{ color: on ? 'var(--a)' : '#fff' }} />", errors: [{ messageId: "raw" }] },
    { code: "<div style={on ? { color: '#fff' } : undefined} />", errors: [{ messageId: "raw" }] },
    { code: "<path style={{ fill: `${tint}` }} />", errors: [{ messageId: "raw" }] },
    { code: "<div style={on && { color: tint }} />", errors: [{ messageId: "raw" }] },
    { code: "<div style={{ color: tint ?? 'var(--a)' }} />", errors: [{ messageId: "raw" }] },
    { code: "<div style={{ color: c, borderColor: '#fff', 'background': 'red' }} />", errors: [{ messageId: "raw" }, { messageId: "raw" }, { messageId: "raw" }] },
  ],
});

tester.run("no-placeholder-as-label", rule("no-placeholder-as-label"), {
  valid: [
    "<Input label='שם' placeholder='למשל: דנה' />",
    "<input aria-label='חיפוש' placeholder='חיפוש' />",
    "<label>שם <input placeholder='דנה' /></label>",
    "<><label htmlFor='n'>שם</label><input id='n' placeholder='דנה' /></>",
    "<input {...props} placeholder='דנה' />",
    "<input type='submit' placeholder='x' />",
    "<><input id='n' placeholder='דנה' /><label htmlFor='n'>שם</label></>",
    "<><label htmlFor={fid}>שם</label><input id={fid} placeholder='דנה' /></>",
  ],
  invalid: [
    bad("<input placeholder='חיפוש' />", "only"),
    bad("<Textarea placeholder='כתבו כאן' />", "only"),
    bad("<><label htmlFor='other'>x</label><input id='n' placeholder='דנה' /></>", "only"),
    bad("<>{/* htmlFor='n' */}<input id='n' placeholder='דנה' /></>", "only"),
  ],
});

tester.run("no-readonly-or-disabled-inputs", rule("no-readonly-or-disabled-inputs"), {
  valid: ["<input disabled={saving} />", "<Input disabled={busy} />", "<input readOnly={false} />", "<button disabled />"],
  invalid: [
    bad("<input readOnly value={v} />", "off"),
    bad("<Input disabled />", "off"),
    bad("<textarea disabled={true} />", "off"),
  ],
});

// MEH-4480: the rule reads the file name, so it is run with one.
describe("dashboard-page-template", () => {
  const run = (code, filename) =>
    linter
      .verify(code, [{ files: ["**/*.{js,jsx}"], languageOptions: LANG, plugins: { ds: { rules: { r: rule("dashboard-page-template") } } }, rules: { "ds/r": "error" } }], filename)
      .map((m) => m.messageId || `fatal: ${m.message}`);
  const IMPORT_HEADER = 'import PageHeader from "@/components/ui/PageHeader";';
  it("reports PageHeader imported by a dashboard page", () => {
    expect(run(IMPORT_HEADER, "app/[locale]/producer/dashboard/events/page.js")).toEqual(["template"]);
    expect(run(IMPORT_HEADER, "app/[locale]/producer/dashboard/page.js")).toEqual(["template"]);
  });
  it("reports it in a page's Client file and through a relative path", () => {
    expect(run(IMPORT_HEADER, "app/[locale]/producer/dashboard/orders/new/ManualOrderClient.jsx")).toEqual(["template"]);
    expect(run('import PageHeader from "../../../../../../components/ui/PageHeader";', "app/[locale]/producer/dashboard/orders/page.js")).toEqual(["template"]);
  });
  it("leaves alone DashboardPage, and PageHeader outside dashboard pages", () => {
    expect(run('import DashboardPage from "@/components/ui/DashboardPage";', "app/[locale]/producer/dashboard/events/page.js")).toEqual([]);
    expect(run(IMPORT_HEADER, "components/ui/DashboardPage.jsx")).toEqual([]);
    expect(run(IMPORT_HEADER, "app/[locale]/admin/page.js")).toEqual([]);
  });
});

describe("wired through the repo's eslint.config.mjs", () => {
  const eslint = new ESLint({ cwd: path.resolve(__dirname, "..") });
  const rulesIn = async (rel) => {
    const [res] = await eslint.lintFiles([rel]);
    return res.messages.map((m) => m.ruleId).filter((r) => r?.startsWith("design-system/"));
  };

  it.each([
    ["components/ui/Button.jsx", "design-system/no-html-button"],
    ["components/ui/OfferCard.jsx", "design-system/no-html-heading"],
    ["components/ui/Select.jsx", "design-system/no-html-select"],
    ["components/ui/Textarea.jsx", "design-system/no-html-textarea"],
    ["components/ui/StatePill.jsx", "design-system/no-html-status-pill"],
    ["components/ui/DataTable.jsx", "design-system/no-html-table"],
  ])("the owner %s is exempt from %s", async (file, ruleId) => {
    expect(await rulesIn(file)).not.toContain(ruleId);
  });

  // A page path is counted, not exempt. Since MEH-4467 (PR #6566) no page
  // holds a raw <button> any more (the no-html-button ratchet is 0), so the
  // button case lints a snippet under a real page's path: the config's
  // file globs decide, exactly as for the file itself. Headings still have a
  // real anchor: admin/settings/ChecklistSettings.jsx keeps raw headings
  // (the ratchet baseline lists them); when they move, point it elsewhere.
  const rulesInText = async (code, rel) => {
    const [res] = await eslint.lintText(code, { filePath: path.resolve(__dirname, "..", rel) });
    return res.messages.map((m) => m.ruleId).filter((r) => r?.startsWith("design-system/"));
  };
  it("a raw button in a page component is counted (snippet at admin/settings/ChecklistSettings.jsx)", async () => {
    const found = await rulesInText(
      "export default function X() { return <button type=\"button\" onClick={() => {}}>שמירה</button>; }\n",
      "app/[locale]/admin/settings/ChecklistSettings.jsx",
    );
    expect(found).toContain("design-system/no-html-button");
  });
  it("a page component with raw headings is counted (admin/ChecklistSettings)", async () => {
    const found = await rulesIn("app/[locale]/admin/settings/ChecklistSettings.jsx");
    expect(found).toContain("design-system/no-html-heading");
  });
}, 60_000);
