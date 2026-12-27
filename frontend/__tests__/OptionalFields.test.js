/**
 * In a form that marks required fields with a star, every other field says
 * «(לא חובה)» (components/ui/OptionalMark.jsx). Reads the source, because no
 * single render reaches every form. A field in such a form that is neither
 * fails here until it is marked, or listed below with why it needs no mark.
 *
 * Forms with no star at all are not held to this yet: their count is a
 * baseline that may only go down.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import he from "@/messages/he.json";

const FIELDS = "Input|Textarea|Select|PasswordField|DateField|DateTimeField";
const WITHOUT_STAR_BASELINE = 105;

// "<file> <label source>": why neither mark belongs there.
const EXEMPT = {
  'app/[locale]/recommend/RecommendClient.jsx t("field_instagram_label")': "one of three is needed, and the group says so",
  'app/[locale]/recommend/RecommendClient.jsx t("field_phone_label")': "one of three is needed, and the group says so",
  'app/[locale]/recommend/RecommendClient.jsx t("field_website_label")': "one of three is needed, and the group says so",
  'app/[locale]/settings/page.jsx t("field_email_label")': "read only",
  'components/ExperienceForm.jsx t("is_recurring")': "no visible label",
  'components/dashboard/orders/OrderDialogs.jsx t("decline_title")': "a choice already made",
  'components/dashboard/orders/ShippingSettings.jsx t("shipping_transit")': "a choice already made («לא להציג»)",
};

/** @param {string} dir @returns {string[]} */
const files = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (path === "components/ui" || path === "components/admin" || name === "admin" || name === "dev") return [];
    if (statSync(path).isDirectory()) return files(path);
    return /\.jsx?$/.test(name) ? [path] : [];
  });

/** The attribute text of every field's opening tag. @param {string} source */
function fieldTags(source) {
  const tags = [];
  for (const m of source.matchAll(new RegExp(`<(?:${FIELDS})\\b`, "g"))) {
    let i = m.index + m[0].length;
    for (let depth = 0; i < source.length && !(source[i] === ">" && depth === 0); i += 1) {
      if (source[i] === "{") depth += 1;
      else if (source[i] === "}") depth -= 1;
    }
    tags.push(source.slice(m.index + m[0].length, i));
  }
  return tags;
}

/** The value of `label={…}` or `label="…"`. @param {string} attrs */
function labelSource(attrs) {
  const quoted = attrs.match(/\blabel="([^"]*)"/);
  if (quoted) return quoted[1];
  const start = attrs.search(/\blabel=\{/);
  if (start < 0) return null;
  let i = attrs.indexOf("{", start);
  const from = i + 1;
  for (let depth = 0; i < attrs.length; i += 1) {
    if (attrs[i] === "{") depth += 1;
    else if (attrs[i] === "}" && (depth -= 1) === 0) break;
  }
  return attrs.slice(from, i);
}

/** Does the Hebrew behind this label already say the field may be left empty? */
function saysOptional(source, label) {
  // One file may bind `t` to several namespaces; any of them can hold the key.
  const spaces = [...source.matchAll(/const (\w+) = useTranslations\("([\w.]*)"\)/g)];
  const texts = [...label.matchAll(/\b(t\w*)\(\s*"([\w.]+)"/g)].flatMap(([, t, key]) =>
    spaces
      .filter((space) => space[1] === t)
      .map((space) => `${space[2]}.${key}`.split(".").filter(Boolean).reduce((node, part) => node?.[part], he)),
  );
  return [label, ...texts].some((text) => typeof text === "string" && /לא חובה|רשות|אם יש/.test(text));
}

const unmarked = [...files("app"), ...files("components")].flatMap((file) => {
  const source = readFileSync(file, "utf8");
  return fieldTags(source).flatMap((attrs) => {
    const label = labelSource(attrs);
    if (label === null || /(?<![\w-])required\b|optional/i.test(attrs) || saysOptional(source, label)) return [];
    return [{ file, label, starred: source.includes("<RequiredNote") }];
  });
});

describe("fields that may be left empty say so", () => {
  it("in a form with a star, each field is required, marked, or listed", () => {
    const found = unmarked.filter((f) => f.starred).map((f) => `${f.file} ${f.label}`);
    expect(found.filter((f) => !(f in EXEMPT))).toEqual([]);
    expect(Object.keys(EXEMPT).filter((f) => !found.includes(f))).toEqual([]);
  });

  it("the unmarked fields in forms with no star only get fewer", () => {
    expect(unmarked.filter((f) => !f.starred).length).toBeLessThanOrEqual(WITHOUT_STAR_BASELINE);
  });
});
