#!/usr/bin/env node
/**
 * Purpose:  Take names off scripts/checks/duplicate-name-baseline.txt. Two
 *           copies of one helper become one shared file (FOLD); two different
 *           things under one name each get their own (RENAME, a file-local or
 *           default-exported name, so no other file changes).
 * Usage:    node scripts/codemods/duplicate-names.mjs
 * Safe because: a copy is folded only while its text is still the one below;
 *           a copy that changed since is reported and left alone.
 * History:  MEH-4467 (Sapir 29/12/2026, shrink the debts by script).
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../frontend");
const need = createRequire(path.join(FRONTEND, "package.json"));
const { parse } = need("@babel/parser");
const traverse = need("@babel/traverse").default;
const L = "app/[locale]/";

const RENAME = [
  // the browser half of a page is called what its file is called
  [`${L}about/AboutClient.jsx`, "AboutPage", "AboutClient"],
  [`${L}admin/AdminLayoutClient.jsx`, "AdminLayout", "AdminLayoutClient"],
  [`${L}events/EventsClient.jsx`, "EventsPage", "EventsClient"],
  [`${L}map/MapClient.jsx`, "MapPage", "MapClient"],
  [`${L}producer/dashboard/DashboardLayoutClient.jsx`, "ProducerDashboardLayout", "DashboardLayoutClient"],
  [`${L}register/producer/RegisterProducerClient.jsx`, "RegisterProducerPage", "RegisterProducerClient"],
  [`${L}freshness/confirm/ConfirmClient.jsx`, "ConfirmClient", "FreshnessConfirmClient"],
  [`${L}newsletter/confirm/ConfirmClient.jsx`, "ConfirmClient", "NewsletterConfirmClient"],
  [`${L}delivery-waitlist/unsubscribe/UnsubscribeClient.jsx`, "UnsubscribeClient", "DeliveryWaitlistUnsubscribe"],
  [`${L}newsletter/unsubscribe/UnsubscribeClient.jsx`, "UnsubscribeClient", "NewsletterUnsubscribe"],
  [`${L}unsubscribe/weekly/UnsubscribeClient.jsx`, "UnsubscribeClient", "WeeklySummaryUnsubscribe"],
  // different things
  ["components/BadgeRow.jsx", "Badge", "RowBadge"],
  [`${L}order/[id]/OrderStatusClient.jsx`, "CancelDialog", "BuyerCancelDialog"],
  ["components/HomeWhatsOn.jsx", "DateTile", "WhenTile"],
  [`${L}events/EventsClient.jsx`, "EmptyState", "NothingListed"],
  [`${L}admin/settings/page.js`, "Field", "SettingField"],
  [`${L}producer/dashboard/edit/LocationsEditor.jsx`, "Field", "LocationField", "components/LocationField.jsx"],
  ["components/ExperienceForm.jsx", "Field", "ExperienceField"],
  ["components/admin/OwnerInvitePanel.jsx", "Field", "InviteField"],
  ["components/admin/ProducerForm.jsx", "Field", "ProducerField"],
  ["components/PageFillReview.jsx", "HoursText", "HoursLines"],
  [`${L}claim/ClaimClient.jsx`, "Preview", "ClaimPreview"],
  [`${L}owner-invite/OwnerInviteClient.jsx`, "Preview", "InvitePreview"],
  ["components/HeroSearch.jsx", "Row", "SuggestionRow"],
  ["components/admin/KashrutCertReading.jsx", "Row", "ReadingRow"],
  ["components/RegistrationsList.jsx", "Rows", "SignupBlocks"],
  ["components/producer/ToolGroupCard.jsx", "Rows", "ToolRows"],
  [`${L}admin/producers/ReviewEvidence.jsx`, "Section", "EvidenceSection"],
  [`${L}dev/components/page.jsx`, "Section", "CatalogSection"],
  ["components/HeroSearch.jsx", "Section", "SuggestionGroup"],
  ["components/admin/ProducerForm.jsx", "Section", "ProducerFormSection"],
  [`${L}rescue/[offerId]/RescueOfferPage.jsx`, "Shell", "RescueOfferShell"],
  ["components/admin/AdminVerifiedPanel.jsx", "Shell", "VerifiedPanelShell"],
  ["lib/delivery-groups.js", "dayLabel", "daysLabel"],
  ["lib/delivery-groups.js", "daysOf", "deliveryDaysOf"],
  ["components/KashrutBadgeStrip.jsx", "daysUntil", "daysToExpiry"],
  [`${L}producers/diet/[dietSlug]/page.js`, "fetchServableSiblings", "fetchServableDiets"],
  ["lib/page-fill.js", "filled", "holdsValue"],
  ["app/og/business/[file]/route.js", "getProducer", "getProducerBySlug"],
  ["components/HomeWhatsOn.jsx", "hhmm", "clockPart"],
  ["lib/time-range.js", "hhmm", "withoutSeconds"],
  ["lib/api-responses.js", "isUrl", "isWebAddress"],
  ["lib/producer-points.js", "isUsableCoord", "isCoordNumber"],
  ["lib/recipe-scale.js", "isolate", "isolateGlyph"],
  ["lib/use-my-orders-nav-gate.js", "load", "loadHasOrders"],
  ["lib/use-test-business-ids.js", "load", "loadTestBusinesses"],
  ["lib/use-events-nav-gate.js", "loadAny", "loadAnyEvent"],
  ["components/StoryCardCanvas.jsx", "photoSrc", "storyPhotoSrc"],
  ["components/producer/feed-post-draw.js", "photoSrc", "feedPhotoSrc"],
  ["lib/use-events-nav-gate.js", "readCache", "readAnyEvent"],
  ["lib/use-experiences-nav-gate.js", "readCache", "readExperienceCount"],
  ["lib/use-hub-nav-gate.js", "readCache", "readHubGate"],
  ["lib/use-my-orders-nav-gate.js", "readCache", "readHasOrders"],
  ["lib/map-view-state.js", "readRaw", "readViewRecord"],
  [`${L}privacy/page.js`, "renderBody", "privacySection"],
  [`${L}terms/page.js`, "renderBody", "termsSection"],
  ["components/dashboard/orders/OrderWindowsCard.jsx", "rowsFrom", "windowRowsFrom"],
  ["components/EventForm.jsx", "seed", "eventFormSeed"],
  ["components/ExperienceForm.jsx", "seed", "experienceFormSeed"],
  ["lib/admin-billing-export.js", "shekels", "csvShekels"],
  [`${L}admin/kashrut/page.js`, "shortDate", "dateWithFullYear"],
];

const head = (name, purpose, users) => `// @ts-check\n/**\n * Module:   ${name}\n * Purpose:  ${purpose}\n * Related:  ${users}\n * History:  MEH-4467 (two copies folded into one).\n */\n`;

/** name(s), the shared file, its text when it is new, and the copies: file → the exact old text. */
const FOLD = [
  { names: ["clamp"], from: "@/lib/panel-position", copies: { "components/ui/Tooltip.jsx": ["clamp"] }, like: /^clamp = \(min, value, max\) => Math\.min\(Math\.max\(value, min\), Math\.max\(min, max\)\)$/ },
  { names: ["isCloudinaryUrl"], from: "@/lib/cloudinary", copies: { [`${L}claim/ClaimClient.jsx`]: ["isCloudinaryUrl"], [`${L}owner-invite/OwnerInviteClient.jsx`]: ["isCloudinaryUrl"] }, like: /new URL\(value\)\.hostname === "res\.cloudinary\.com"/ },
  { names: ["prefersReducedMotion"], from: "@/lib/reduced-motion", copies: { "components/brand/SeedBurst.jsx": ["prefersReducedMotion"] }, like: /prefers-reduced-motion: reduce/ },
  {
    names: ["pad2", "finiteOrNull", "isWholeNumber"], from: "@/lib/numbers", rename: { num: "finiteOrNull" },
    copies: { [`${L}producer/[id]/lib/order-status.js`]: ["pad2"], "lib/hours.js": ["pad2"], "lib/delivery-time.js": ["num"], "lib/first-moments.js": ["num"], "components/EventForm.jsx": ["isWholeNumber"], "components/ExperienceForm.jsx": ["isWholeNumber"] },
    like: /^(pad2 = \(n\) => String\(n\)\.padStart\(2, "0"\)|num = \(v\) => \(typeof v === "number" && Number\.isFinite\(v\) \? v : null\)|isWholeNumber = \(value\) => Number\.isInteger\(Number\(value\)\))$/,
    create: ["lib/numbers.js", `${head("numbers", "The one-line questions about a number that several files ask.", "lib/hours.js · lib/delivery-time.js · components/EventForm.jsx")}
/** 7 → "07", for a clock. @param {number} n */
export const pad2 = (n) => String(n).padStart(2, "0");

/** The number itself, or null for a missing, text or endless one. @param {unknown} v @returns {number | null} */
export const finiteOrNull = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** What a form field holds is a whole number; an empty field counts as 0. @param {unknown} value */
export const isWholeNumber = (value) => Number.isInteger(Number(value));
`],
  },
  {
    names: ["hasStorage"], from: "@/lib/has-storage", copies: { "lib/recently-viewed.js": ["hasStorage"], "lib/user-location.js": ["hasStorage"] },
    like: /typeof window !== "undefined" && !!window\.localStorage/,
    create: ["lib/has-storage.js", `${head("has-storage", "Whether this browser lets the page read localStorage.", "lib/storage-fallback.js (the stand-in) · lib/recently-viewed.js · lib/user-location.js")}
/** @returns {boolean} */
export function hasStorage() {
  try {
    return typeof window !== "undefined" && !!window.localStorage;
  } catch {
    return false;
  }
}
`],
  },
  {
    names: ["callListeners"], from: "@/lib/call-listeners", rename: { notify: "callListeners" }, args: "listeners",
    copies: { "lib/favorites-cache.js": ["notify"], "lib/saved-cache.js": ["notify"] }, like: /^function notify\(\) \{ listeners\.forEach\(\(l\) => \{ try \{ l\(\); \} catch/,
    create: ["lib/call-listeners.js", `${head("call-listeners", "Call every subscriber of a cache; one that throws does not stop the rest.", "lib/favorites-cache.js · lib/saved-cache.js")}
/** @param {Iterable<() => void>} listeners */
export function callListeners(listeners) {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Never let one bad listener break the others.
    }
  }
}
`],
  },
  {
    names: ["AMOUNT_SENTINEL", "splitAroundAmount"], from: "@/lib/amount-slot", copies: { "components/CardFulfillmentLine.jsx": ["AMOUNT_SENTINEL", "splitAroundAmount"], "components/DeliveryBlock.jsx": ["AMOUNT_SENTINEL", "splitAroundAmount"] },
    like: /^(AMOUNT_SENTINEL = "\\u0000"|function splitAroundAmount)/,
    create: ["lib/amount-slot.js", `${head("amount-slot", "Put an element where a translated sentence has its amount.", "components/CardFulfillmentLine.jsx · components/DeliveryBlock.jsx")}
// Written as the escape, never a literal NUL: grep would call the file binary.
export const AMOUNT_SENTINEL = "\\u0000";

/** The words on each side of the amount. @param {string} text */
export function splitAroundAmount(text) {
  const [before, after = ""] = text.split(AMOUNT_SENTINEL);
  return { before, after };
}
`],
  },
  {
    names: ["amountOf"], from: "@/components/admin/amount-of", copies: { [`${L}admin/billing/page.js`]: ["amountOf"], "components/admin/BillingYearCard.jsx": ["amountOf"] },
    like: /function Amount\(\) \{ return <span>\{formatAgorot\(agorot\)\}<\/span>; \}/,
    create: ["components/admin/amount-of.jsx", `${head("amount-of", "An amount as the element t.rich() asks for.", "app/[locale]/admin/billing/page.js · components/admin/BillingYearCard.jsx")}
import { formatAgorot } from "@/lib/money";

/** @param {number} agorot */
export const amountOf = (agorot) =>
  function Amount() {
    return <span>{formatAgorot(agorot)}</span>;
  };
`],
  },
];

const read = (f) => fs.readFileSync(path.join(FRONTEND, f), "utf8");
const write = (f, s) => fs.writeFileSync(path.join(FRONTEND, f), s);
const tree = (s) => parse(s, { sourceType: "module", plugins: ["jsx"] });
const apply = (s, edits) => [...new Map(edits.map((e) => [e[0], e])).values()].sort((a, b) => b[0] - a[0]).reduce((t, [from, to, put]) => t.slice(0, from) + put + t.slice(to), s);

function programScope(text) {
  let scope;
  traverse(tree(text), { Program(p) { scope = p.scope; p.stop(); } });
  return scope;
}

/** Every place that reads a binding, JSX included, with shorthand props kept right. */
function uses(binding, to) {
  return binding.referencePaths.map((r) => {
    // the default export of a declaration is listed as a use of itself
    if (/^Export/.test(r.node.type)) return null;
    const short = r.parentPath.isObjectProperty() && r.parent.shorthand;
    return [r.node.start, r.node.end, short ? `${binding.identifier.name}: ${to}` : to];
  }).filter(Boolean);
}

const left = [];

// `definedIn`: the name is imported here from that file, where it is renamed too
function rename([file, from, to, definedIn]) {
  if (definedIn) {
    const word = `export function ${from}(`;
    if (!read(definedIn).includes(word)) return left.push(`${definedIn}: ${from} is not there any more`);
    write(definedIn, read(definedIn).replace(word, `export function ${to}(`));
  }
  const text = read(file);
  const scope = programScope(text);
  const binding = scope.bindings[from];
  if (!binding) return left.push(`${file}: ${from} is not there any more`);
  if (!definedIn && binding.path.isImportSpecifier()) return left.push(`${file}: ${from} is imported, name the file it comes from`);
  if (text.includes(`export { ${from}`) || binding.path.parentPath.isExportNamedDeclaration() || binding.path.parentPath.parentPath?.isExportNamedDeclaration()) return left.push(`${file}: ${from} is exported by name`);
  if (new RegExp(`\\b${to}\\b(?!\\.jsx?|["'/])`).test(text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, ""))) return left.push(`${file}: ${to} is taken`);
  // closing tags are not bindings' references in Babel
  const closing = [];
  traverse(tree(text), { JSXClosingElement(p) { const n = p.node.name; if (n.name === from && p.scope.getBinding(from)?.identifier.start === binding.identifier.start) closing.push([n.start, n.end, to]); } });
  const id = binding.identifier;
  write(file, apply(text, [[id.start, id.end, to], ...uses(binding, to), ...closing]));
}

function addImport(text, names, from) {
  const body = tree(text).program.body;
  const imports = body.filter((n) => n.type === "ImportDeclaration");
  const same = imports.find((n) => n.source.value === from && n.specifiers.every((s) => s.type === "ImportSpecifier"));
  if (same) {
    const add = names.filter((n) => !same.specifiers.some((s) => s.local.name === n));
    if (!add.length) return text;
    const end = same.specifiers.at(-1).end;
    return `${text.slice(0, end)}, ${add.join(", ")}${text.slice(end)}`;
  }
  const line = `import { ${names.join(", ")} } from "${from}";\n`;
  // no import yet: after the header, before the first statement and its comment
  if (!imports.length) {
    const first = body[0].leadingComments?.at(-1);
    const start = first && body[0].leadingComments.length > 1 ? first.start : body[0].start;
    return `${text.slice(0, start)}${line}\n${text.slice(start)}`;
  }
  const at = text.indexOf("\n", imports.at(-1).end) + 1;
  return text.slice(0, at) + line + text.slice(at);
}

/** An import that only the removed copy used goes with it. */
function dropIdleImports(text, before) {
  const was = programScope(before).bindings;
  const now = programScope(text).bindings;
  const idle = Object.keys(now).filter((n) => now[n].kind === "module" && !now[n].referenced && was[n]?.referenced);
  const edits = [];
  for (const n of tree(text).program.body.filter((x) => x.type === "ImportDeclaration" && x.specifiers.some((s) => idle.includes(s.local.name)))) {
    const kept = n.specifiers.filter((s) => !idle.includes(s.local.name));
    if (!kept.length) edits.push([n.start, text.indexOf("\n", n.end) + 1, ""]);
    else if (kept.every((s) => s.type === "ImportSpecifier") && n.specifiers.every((s) => s.type === "ImportSpecifier")) edits.push([n.start, n.end, `import { ${kept.map((s) => text.slice(s.start, s.end)).join(", ")} } from "${n.source.value}";`]);
  }
  return edits.length ? apply(text, edits) : text;
}

function fold({ from, copies, like, create, rename: to = {}, args }) {
  for (const [file, names] of Object.entries(copies)) {
    const text = read(file);
    const scope = programScope(text);
    const edits = [];
    for (const name of names) {
      const binding = scope.bindings[name];
      const node = binding?.path.node;
      if (!node || !like.test(text.slice(node.start, node.end).replace(/\s+/g, " "))) { left.push(`${file}: ${name} is not the copy it was`); break; }
      const whole = binding.path.isVariableDeclarator() ? binding.path.parent : node;
      // its own short comment goes with it; a long one says more than the helper does and stays
      const own = (whole.leadingComments || []).reduceRight((s, c) => (/^[ \t]*\n?[ \t]*$/.test(text.slice(c.end, s)) ? c.start : s), whole.start);
      const before = text.slice(own, whole.start).split("\n").length > 5 ? whole.start : own;
      let end = text[whole.end] === ";" ? whole.end + 1 : whole.end;
      while (text[end] === "\n") end += 1;
      edits.push([before, end, ""]);
      for (const use of binding.referencePaths) {
        const call = use.parentPath.isCallExpression() && use.key === "callee" ? use.parent : null;
        if (args && call) edits.push([call.start, call.end, `${to[name]}(${args})`]);
        else if (to[name]) edits.push([use.node.start, use.node.end, to[name]]);
      }
    }
    if (edits.filter((e) => e[2] === "").length < names.length) continue;
    if (create && !fs.existsSync(path.join(FRONTEND, create[0]))) write(...create);
    // a constant that was deleted may be read by a sibling that was deleted too
    const gone = edits.filter((e) => e[2] === "");
    const kept = edits.filter((e) => e[2] === "" || !gone.some((g) => e[0] >= g[0] && e[1] <= g[1]));
    write(file, dropIdleImports(addImport(apply(text, kept), names.map((n) => to[n] || n), from), text));
  }
}

FOLD.forEach(fold);
RENAME.forEach(rename);
console.log(`left alone: ${left.length}\n${left.join("\n")}`);
