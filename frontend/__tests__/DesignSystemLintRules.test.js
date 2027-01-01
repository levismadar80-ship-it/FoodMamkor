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

// 24/12: six screens glued the currency sign to a number by hand.
tester.run("no-hand-price", rule("no-hand-price"), {
  valid: ["<Input startAdornment={MARKET.currencySymbol} />", "const a = formatAgorot(1200);", "const a = `${MARKET.currencySymbol}`;"],
  invalid: [
    bad("const a = `${shekelsText(n)}\\u00A0${MARKET.currencySymbol}`;", "glue"),
    bad("const a = shekels(n) + MARKET.currencySymbol;", "glue"),
  ],
});

// 24/12: the white box, in the shapes the sweep replaced.
tester.run("no-html-card", rule("no-html-card"), {
  valid: [
    "<Card padding='lg'>א</Card>",
    "<li className='rounded-md border border-border bg-surface p-3'>שורה</li>",
    "<div className='absolute rounded-lg border border-border bg-surface p-4'>תפריט</div>",
    "<div className='rounded-lg bg-surface p-4'>בלי מסגרת</div>",
  ],
  invalid: [
    bad("<section className='bg-surface border border-border rounded-md p-5'>א</section>", "hand"),
    bad("<div className={`rounded-lg border border-border bg-surface-card p-4 ${wide}`}>א</div>", "hand"),
  ],
});

// 1/1/2027: the day buttons of the order window, and the ways a class can hide.
tester.run("no-hand-look", rule("no-hand-look"), {
  valid: [
    "<Button className='w-full'>שליחה</Button>",
    "<div className='rounded-lg border bg-surface'>א</div>",
    "<Link href='/x' className='rounded-sm text-primary hover:bg-primary/10'>א</Link>",
    "<Pressable className='flex border-b bg-transparent border-t-2'>שורה</Pressable>",
    "<Pressable className={buttonLook('outlined')}>א</Pressable>",
    "<Link className='border-b-2 border-primary border-solid'>לשונית</Link>",
    "<Pressable className='border border-transparent bg-bottom focus:ring-2'>א</Pressable>",
    "const LOOK = { on: 'font-bold', off: '' }; const a = <Pressable className={LOOK[state]}>א</Pressable>;",
  ],
  invalid: [
    bad("<Pressable className='rounded-md border border-border p-3'>יום א</Pressable>", "hand"),
    bad("<Pressable className={`p-3 ${on ? 'bg-primary text-white' : 'text-text'}`}>יום א</Pressable>", "hand"),
    bad("const BOX = 'rounded-full shadow-md'; const a = <Link className={BOX}>א</Link>;", "hand"),
    bad("<Button className='border border-border'>א</Button>", "hand"),
    bad("<Pressable className='aria-pressed:bg-primary'>א</Pressable>", "hand"),
    bad("<Pressable className='!bg-primary'>א</Pressable>", "hand"),
    bad("<Pressable className='sm:border sm:border-border'>א</Pressable>", "hand"),
    bad("<Pressable className='border-x border-y'>א</Pressable>", "hand"),
    bad("const LOOK = { on: 'bg-primary', off: '' }; const a = <Pressable className={LOOK.on}>א</Pressable>;", "hand"),
    bad("<label className={`quiet-fill ${wide}`}>א</label>", "hand"),
  ],
});

tester.run("no-html-button", rule("no-html-button"), {
  valid: ["<Button>שמירה</Button>", "<ButtonSpinner />"],
  invalid: [bad("<button onClick={f}>שמירה</button>")],
});

tester.run("no-html-details", rule("no-html-details"), {
  valid: ["<FaqRow question='איך מזמינים?'>כך</FaqRow>", "<DisclosureRow label='עוד'>כך</DisclosureRow>"],
  invalid: [bad("<details><summary>איך מזמינים?</summary>כך</details>")],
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

tester.run("no-html-file", rule("no-html-file"), {
  valid: ["<PhotoField onPick={f} />", "<input type='text' />"],
  invalid: [bad("<input type='file' accept='image/*' />")],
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
    bad("<span className='text-compact px-2 rounded-full bg-green-50 text-primary'>פעיל</span>", "hand"),
    bad("<span className={`px-2 rounded-full ${STATUS_STYLE[row.status]}`}>{x}</span>", "hand"),
    bad("<span className={`text-xs border px-2 rounded-full ${cls}`}>{x}</span>", "hand"),
    bad("<span className={`text-xs px-2 rounded-full ${cls || 'bg-background-alt'}`}>{x}</span>", "hand"),
  ],
});

tester.run("no-html-notice-box", rule("no-html-notice-box"), {
  valid: [
    "<Notice tone='warning'>המיקום לא נמצא</Notice>",
    "<InlineMessage variant='box' className='rounded-md px-3 py-2'>לא נשמר</InlineMessage>",
    "<div className='rounded-lg bg-surface border border-border p-4'>כרטיס</div>",
    "<div className='rounded-md p-3 hover:bg-green-50'>שורה</div>",
    "<div className='h-24 bg-green-50 rounded-md'>מקום לתמונה</div>",
  ],
  invalid: [
    bad("<div className='bg-green-50 text-primary border border-primary/30 rounded-md p-3 text-sm'>מילאנו</div>", "hand"),
    bad("<p className='text-warning-800 bg-warning-50 rounded-md px-3 py-2'>שימו לב</p>", "hand"),
    bad("<div className={`rounded-lg bg-primary/5 p-4 ${className}`}>הודעה</div>", "hand"),
  ],
});

tester.run("no-side-stripe", rule("no-side-stripe"), {
  valid: [
    "<div className='border-s-2 border-border ps-4'>שדות</div>",
    "<blockquote className='border-s-2 border-accent ps-4'>ציטוט</blockquote>",
    "<div className='border border-primary rounded-lg'>תיבה</div>",
    "<div className='border-b-2 border-primary'>לשונית</div>",
    "<div className='border-s border-primary'>קו דק</div>",
    "<div className='rounded-s-2xl border-e-0'>תיבה</div>",
  ],
  invalid: [
    bad("<div className='border-s-4 border-primary bg-green-50 p-4'>טיפ</div>", "stripe"),
    bad("<li className='border-e-2 border-danger-500'>שורה</li>", "stripe"),
    bad("<div className='rounded-md md:border-l-4 border-warning-400'>שורה</div>", "stripe"),
    bad("<Link className='border-s-[3px] border-accent'>א</Link>", "stripe"),
    bad("<div className={`p-3 border-s-2 ${tone}`}>שורה</div>", "stripe"),
  ],
});

tester.run("no-label-pill", rule("no-label-pill"), {
  valid: [
    "<p className='text-xs font-semibold text-primary'>המוצר המוביל</p>",
    "<Pressable className='rounded-full bg-primary/10 px-3 text-xs'>הכל</Pressable>",
    "<Link className='rounded-full border border-border px-2 text-xs'>שוק</Link>",
    "<li className='inline-flex gap-1 text-xs'>צמחוני</li>",
    "<div className='rounded-full bg-primary/10 size-10' />",
    // counted by no-html-status-pill
    "<span className='rounded-full bg-green-50 text-primary px-2 text-xs'>פעיל</span>",
    "<div><Link className='rounded-full bg-green-50 px-3 text-xs'>שוק</Link><p>טקסט</p></div>",
  ],
  invalid: [
    bad("<p className='rounded-full bg-accent/10 px-2.5 text-xs'>המוצר המוביל</p>", "pill"),
    bad("<span className='rounded-full bg-primary/10 px-1.5 text-compact'>היום</span>", "pill"),
    bad("<div><Link className='rounded-full bg-green-50 px-3 text-xs'>שוק</Link><PageTitle>א</PageTitle></div>", "pill"),
    bad("<div><Link className='rounded-full bg-surface-card px-3 text-xs'>סדנה</Link> <h2>א</h2></div>", "pill"),
    bad("<li className='rounded-full border border-border px-2 text-xs'>צמחוני</li>", "line"),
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

// The six circles it replaced were written in these shapes.
tester.run("no-html-step-number", rule("no-html-step-number"), {
  valid: [
    "<StepNumber n={i + 1} />",
    "<span className='rounded-full'>{count}</span>",
    "<span className='rounded-full'>{i + 1} מתוך 3</span>",
    "<span className='font-bold'>{i + 1}</span>",
    "<span className='rounded-full'><Check /></span>",
    "<span className='rounded-full'>3</span>", // a sample marker in the map legend
  ],
  invalid: [
    bad("<span className='h-7 w-7 rounded-full bg-green-50'>{i + 1}</span>", "hand"),
    bad("<span className={`rounded-full ${tone}`}>\n  {n}\n</span>", "hand"),
  ],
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

tester.run("no-value-in-field-box", rule("no-value-in-field-box"), {
  valid: [
    "<p className='text-base font-bold'>{profile?.name}</p>",
    "<span className='border rounded-sm px-3 py-1'>{city.name}</span>",
    "<p className='border rounded-sm px-3 py-2'>{error}</p>",
    "<p className='border rounded-md px-3 py-2'>{t('intro')}</p>",
    "<div className='border-t rounded-md px-3'>{item.name}</div>",
    "<div className='border rounded-md px-3'><b>{item.name}</b><Button /></div>",
  ],
  invalid: [
    bad("<p className='bg-bg-subtle border border-border rounded-sm px-3 py-2'>{profile?.name}</p>", "box"),
    bad("<div className='border rounded-md px-4'><bdi dir='ltr'>{user.email}</bdi></div>", "box"),
    bad("<p className={`border rounded-sm px-3 ${x}`}>{order.phone}</p>", "box"),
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
    ["components/ui/DisclosureRow.jsx", "design-system/no-html-details"],
    ["components/ui/OfferCard.jsx", "design-system/no-html-heading"],
    ["components/ui/Select.jsx", "design-system/no-html-select"],
    ["components/ui/StepNumber.jsx", "design-system/no-html-step-number"],
    ["components/ui/Textarea.jsx", "design-system/no-html-textarea"],
    ["components/ui/StatePill.jsx", "design-system/no-html-status-pill"],
    ["components/ui/Notice.jsx", "design-system/no-html-notice-box"],
    ["components/ui/DataTable.jsx", "design-system/no-html-table"],
  ])("the owner %s is exempt from %s", async (file, ruleId) => {
    expect(await rulesIn(file)).not.toContain(ruleId);
  });

  // A page path is counted, not exempt. Since MEH-4467 (PR #6566) no page
  // holds a raw <button> any more (the no-html-button ratchet is 0), so the
  // button case lints a snippet under a real page's path: the config's
  // file globs decide, exactly as for the file itself. Headings moved to
  // ui/Heading the same way (24/12), so they use a snippet too.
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
  it("a raw heading and a hand-written white box in a page component are counted (snippet)", async () => {
    const found = await rulesInText(
      'export default function X() { return <section className="bg-surface border border-border rounded-lg p-4"><h2>שעות</h2></section>; }\n',
      "app/[locale]/admin/settings/ChecklistSettings.jsx",
    );
    expect(found).toEqual(expect.arrayContaining(["design-system/no-html-heading", "design-system/no-html-card"]));
  });
}, 60_000);
