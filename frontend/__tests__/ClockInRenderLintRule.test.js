// guard-ok: the clock reads are strings of sample code that ESLint reads, nothing here runs them
/**
 * MEH-4100 — the local `clock/no-clock-in-render` ESLint rule
 * (eslint-rules/clock.mjs): the shapes it reports, the ones it leaves alone,
 * and that the repo's own config runs it on public files and not on admin.
 */
import { describe, it, expect } from "vitest";
import { Linter, ESLint } from "eslint";
import path from "node:path";
import plugin from "../eslint-rules/clock.mjs";

const FRONTEND = path.resolve(__dirname, "..");
const linter = new Linter({ cwd: FRONTEND });
const CONFIG = [{
  files: ["**/*.jsx"],
  languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
  plugins: { clock: plugin },
  rules: { "clock/no-clock-in-render": "error" },
}];
const ids = (code) =>
  linter.verify(code, CONFIG, path.join(FRONTEND, "components/public/Probe.jsx"))
    .map((m) => m.messageId || `fatal: ${m.message}`);
const client = (body) => `"use client";\n${body}`;

describe("clock/no-clock-in-render reports", () => {
  it.each([
    ["a component body", "export default function Card() { const now = new Date(); return <p>{now.getDay()}</p>; }"],
    ["Date.now() in a hook", "function useFresh(at) { return Date.now() - at < 5; }"],
    ["a memo-wrapped arrow", "const Card = memo(() => <p>{Date.now()}</p>);"],
    ["a useState initialiser (the old useMountedNow)", "function useMountedNow() { const [now] = useState(() => new Date()); return now; }"],
    ["a useMemo", "function Card() { return useMemo(() => Date.now(), []); }"],
    ["a list callback", "function List({ rows }) { return rows.filter((r) => r.end > Date.now()).map((r) => <p>{r.id}</p>); }"],
    ["a helper of the same file", "function isOpen(s) { return s.end > Date.now(); }\nfunction Row({ s }) { return isOpen(s) ? <p /> : null; }"],
  ])("%s", (_name, code) => expect(ids(client(code))).toEqual(["clock"]));

  it("an imported function whose `now` falls back to the clock", () => {
    const code = `import { customDayBounds } from "@/lib/custom-request";\nfunction Sheet() { const b = customDayBounds(2); return <p>{b.min}</p>; }`;
    expect(ids(client(code))).toEqual(["fallback"]);
  });

  it("a same-file default, left out: at the call", () => {
    expect(ids(client("function isOpen(s, now = new Date()) { return s.end > now; }\nfunction Row({ s }) { return isOpen(s) ? <p /> : null; }"))).toEqual(["fallback"]);
  });

  it("an option that falls back to the clock", () => {
    const code = `import { orderByDeadline } from "@/lib/order-sheet";\nfunction Line({ slot }) { return <p>{orderByDeadline(slot, { leadHours: 2 })}</p>; }`;
    expect(ids(client(code))).toEqual(["fallback"]);
  });
});

describe("clock/no-clock-in-render leaves alone", () => {
  it.each([
    ["an effect", "function Card() { useEffect(() => { log(Date.now()); }, []); return <p />; }"],
    ["an event handler", "function Card() { const onClick = () => save(new Date()); return <button onClick={onClick} />; }"],
    ["a date built from a value", "function Card({ at }) { return <p>{new Date(at).getDay()}</p>; }"],
    ["a store snapshot", "function useMinute() { return useSyncExternalStore(sub, () => Date.now(), () => 0); }"],
    ["a same-file default that is passed", "function isOpen(s, now = new Date()) { return s.end > now; }\nfunction Row({ s }) { const now = useNow(); return isOpen(s, now) ? <p /> : null; }"],
    ["an imported default that is passed", `import { customDayBounds } from "@/lib/custom-request";\nfunction Sheet() { return <p>{customDayBounds(2, useNow()).min}</p>; }`],
    ["an option that is passed", `import { orderByDeadline } from "@/lib/order-sheet";\nfunction Line({ slot, now }) { return <p>{orderByDeadline(slot, { leadHours: 2, now })}</p>; }`],
  ])("%s", (_name, code) => expect(ids(client(code))).toEqual([]));

  it("a server component", () => {
    expect(ids("export default function Page() { return <p>{Date.now()}</p>; }")).toEqual([]);
  });
});

describe("the repo's config", () => {
  const eslint = new ESLint({ cwd: FRONTEND });
  it.each([
    ["components/public/OrderSheet.jsx", true],
    ["app/[locale]/order/[id]/OrderPickupDay.jsx", true],
    ["app/[locale]/admin/page.js", false],
    ["components/dashboard/Probe.jsx", false],
  ])("%s → %s", async (file, on) => {
    const config = await eslint.calculateConfigForFile(path.join(FRONTEND, file));
    expect(Boolean(config.rules["clock/no-clock-in-render"]?.[0])).toBe(on);
  });
});
