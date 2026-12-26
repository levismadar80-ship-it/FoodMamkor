/**
 * MEH-4133 — `react-runtime/ref-needs-forward-ref` (eslint-rules/react-runtime.mjs).
 *
 * The rule runs through ESLint's Linter on JSX it must report and JSX it must
 * leave alone. Real imports are resolved against the tree (`@/components/Footer`,
 * no forwardRef; `@/components/ui/IconButton`, forwardRef; the
 * `@/components/ui` barrel, followed to `Input.jsx`), so the module check is
 * exercised against repo files, not only against inline code.
 * The incident it guards: MEH-4129, `ref` on FadeInSection (no forwardRef)
 * replaced framer's node under React 19 while vitest on React 18 stayed green.
 */
import { describe, it, expect } from "vitest";
import { Linter } from "eslint";
import path from "node:path";
import plugin, { resolveImport } from "../eslint-rules/react-runtime.mjs";

const linter = new Linter();
const LANG = { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } };
// A file name inside frontend/, so "@/" and "./" imports resolve to the tree.
const FILENAME = path.resolve(__dirname, "../app/[locale]/page-under-test.jsx");

function ids(code) {
  return linter
    .verify(
      code,
      [{ files: ["**/*.jsx"], languageOptions: LANG, plugins: { rr: plugin }, rules: { "rr/ref-needs-forward-ref": "error" } }],
      { filename: FILENAME },
    )
    .map((m) => m.messageId || `fatal: ${m.message}`);
}

describe("ref-needs-forward-ref reports", () => {
  it("ref on a local function component with no forwardRef", () => {
    const code = "function Box(p) { return <div {...p} />; }\nexport default () => <Box ref={r} />;";
    expect(ids(code)).toEqual(["missing"]);
  });
  it("ref on a local arrow component declared below its use", () => {
    const code = "export const A = () => <Box ref={r} />;\nconst Box = (p) => <div {...p} />;";
    expect(ids(code)).toEqual(["missing"]);
  });
  it("ref on a component imported from a real repo file with no forwardRef (Footer)", () => {
    const code = 'import Footer from "@/components/Footer";\nexport default () => <Footer ref={r} />;';
    expect(ids(code)).toEqual(["missing"]);
  });
  it("ref on memo(Local) where Local is a plain function", () => {
    const code = "const B = (p) => <div {...p} />;\nconst M = memo(B);\nexport default () => <M ref={r} />;";
    expect(ids(code)).toEqual(["missing"]);
  });
  it("ref on a barrel export whose file has no forwardRef (Badge via @/components/ui)", () => {
    const code = 'import { Badge } from "@/components/ui";\nexport default () => <Badge ref={r} />;';
    expect(ids(code)).toEqual(["missing"]);
  });
});

describe("ref-needs-forward-ref leaves alone", () => {
  const ok = {
    "a DOM tag": "export default () => <div ref={r} />;",
    "a local forwardRef component": "const Box = forwardRef((p, ref) => <div ref={ref} />);\nexport default () => <Box ref={r} />;",
    "a memo(forwardRef(...)) component": "const Box = memo(forwardRef((p, ref) => <div ref={ref} />));\nexport default () => <Box ref={r} />;",
    "React.forwardRef": "const Box = React.forwardRef((p, ref) => <div ref={ref} />);\nexport default () => <Box ref={r} />;",
    "a real repo file that calls forwardRef (IconButton)": 'import IconButton from "@/components/ui/IconButton";\nexport default () => <IconButton ref={r} label="x" />;',
    "a third-party component": 'import { motion } from "framer-motion";\nimport { Map } from "react-leaflet";\nexport default () => <Map ref={r} />;',
    "a component with no ref": 'import Footer from "@/components/Footer";\nexport default () => <Footer />;',
    "a component held in a prop": "export default ({ As }) => <As ref={r} />;",
    "a barrel export whose file calls forwardRef (Input via @/components/ui)":
      'import { Input } from "@/components/ui";\nexport default () => <Input ref={r} label="x" />;',
    "memo(Local) where Local is forwardRef":
      "const B = forwardRef((p, ref) => <div ref={ref} />);\nconst M = memo(B);\nexport default () => <M ref={r} />;",
    "a dynamic() import (cannot be read)": 'const D = dynamic(() => import("./x"));\nexport default () => <D ref={r} />;',
    "a React.lazy() import": 'const L = React.lazy(() => import("./x"));\nexport default () => <L ref={r} />;',
  };
  for (const [name, code] of Object.entries(ok)) it(name, () => expect(ids(code)).toEqual([]));
});

describe("resolveImport", () => {
  it("resolves @/ to a file under frontend/ and leaves packages alone", () => {
    expect(resolveImport("@/components/ui/IconButton", FILENAME)).toMatch(/components\/ui\/IconButton\.jsx$/);
    expect(resolveImport("react-leaflet", FILENAME)).toBeNull();
    expect(resolveImport("@/components/does-not-exist", FILENAME)).toBeNull();
  });
});
