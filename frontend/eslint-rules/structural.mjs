/**
 * Module:   structural (local ESLint plugin)
 * Purpose:  Rules that used to be greps over source text, ported to the AST so
 *           they read the code's shape and not its spelling: a template split
 *           across lines, a rename or a comment no longer changes the answer
 *           (MEH-3531, Sapir 16/12: «במקום להיות תלוי בשמות משתנים»).
 * Does NOT: block by itself. Every rule is "warn" and
 *           scripts/checks/eslint-ratchet.mjs gates the `structural/` total,
 *           which is 0 and may only go down.
 *           Does NOT follow a value through a variable (`const s = p.slug;
 *           \`/producer/${s}\``) or a spread of an identifier (`{...pose}`).
 * Related:  lib/producer-path.js (the one owner of a business link);
 *           components/FadeInSection.jsx (the entry reveal on kept pages).
 * History:  MEH-3531 (creation; replaces the regex half of
 *           __tests__/ProducerPathGuard.test.js and
 *           scripts/checks/kept-page-motion-guard.sh). Second batch: the
 *           regex/AST scans of DialogContractGuard, NoHandWrittenRouteChangeGuard,
 *           DateFormatGuard, TelHrefOneOwnerGuard, ClipboardGuard and
 *           scripts/checks/map-attribution-guard.sh.
 */

/** True when the subtree names `slug` (an identifier or a `.slug` / `["slug"]` member). */
function mentionsSlug(node) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "Identifier" && node.name === "slug") return true;
  if (node.type === "Literal" && node.value === "slug") return true;
  for (const key of Object.keys(node)) {
    if (key === "parent" || key === "loc" || key === "range") continue;
    const v = node[key];
    if (Array.isArray(v) ? v.some(mentionsSlug) : v && typeof v.type === "string" && mentionsSlug(v)) return true;
  }
  return false;
}

/** A template literal whose text starts with `prefix` and that has an expression. */
function templateFrom(node, prefix) {
  return node && node.type === "TemplateLiteral" && node.expressions.length > 0 && node.quasis[0].value.cooked.startsWith(prefix);
}

/** The text a `+` chain ends with: `"a" + x + "/producer/"` → "/producer/". */
function trailingText(node) {
  if (!node) return "";
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral") return node.quasis[node.quasis.length - 1].value.cooked ?? "";
  if (node.type === "BinaryExpression" && node.operator === "+") return trailingText(node.right);
  return "";
}

/** `/${…slug…}`, or `slug && `/${slug}``: the slug half of the slug-or-id rule. */
function isSlugPath(n) {
  if (n && n.type === "LogicalExpression" && n.operator === "&&") return isSlugPath(n.right);
  return Boolean(n && n.type === "TemplateLiteral" && n.quasis[0].value.cooked === "/" && n.expressions.some(mentionsSlug));
}

const producerPathOwner = {
  meta: {
    type: "problem",
    docs: { description: "Build a business link with producerPath(), never by hand" },
    schema: [],
    messages: {
      slugUnderProducer:
        "/producer/[id] takes a UUID only; a slug there opens «בית העסק הזה לא נמצא». Use producerPath() from @/lib/producer-path.",
      handCopiedRule:
        "This is producerPath()'s slug-or-id rule copied by hand (MEH-3707). Call producerPath() from @/lib/producer-path instead.",
    },
  },
  create(context) {
    if (frontendPath(context) === "lib/producer-path.js") return {};
    return {
      // `/producer/${…slug…}` anywhere in the template: `${SITE_URL}/producer/${p.slug}`
      // and `/${locale}/producer/${slug}` too. Only the expression right after
      // `/producer/` counts, so `/producer/${p.id}?ref=${slug}` is fine.
      TemplateLiteral(node) {
        const hit = node.expressions.some(
          (expr, i) => (node.quasis[i].value.cooked ?? "").endsWith("/producer/") && mentionsSlug(expr),
        );
        if (hit) context.report({ node, messageId: "slugUnderProducer" });
      },
      // `"/producer/" + slug`, and `base + "/producer/" + p.slug`, which parses
      // as `(base + "/producer/") + p.slug`.
      BinaryExpression(node) {
        if (node.operator !== "+") return;
        if (trailingText(node.left).endsWith("/producer/") && mentionsSlug(node.right)) {
          context.report({ node, messageId: "slugUnderProducer" });
        }
      },
      ConditionalExpression(node) {
        const { consequent: a, alternate: b } = node;
        if ((isSlugPath(a) && templateFrom(b, "/producer/")) || (isSlugPath(b) && templateFrom(a, "/producer/"))) {
          context.report({ node, messageId: "handCopiedRule" });
        }
      },
      // `(slug && `/${slug}`) || `/producer/${id}`` is the same rule.
      LogicalExpression(node) {
        if (node.operator !== "||" && node.operator !== "??") return;
        if (isSlugPath(node.left) && templateFrom(node.right, "/producer/")) {
          context.report({ node, messageId: "handCopiedRule" });
        }
      },
    };
  },
};

const MOTION_SOURCES = new Set(["framer-motion", "motion/react", "motion/react-client"]);
const POSE_PROPS = new Set(["initial", "whileInView"]);

/** `initial={false}` has no pose to go back to; everything else does. */
function isPose(name, value) {
  if (name === "whileInView") return true;
  if (!value) return false; // a bare `initial` is `true`: no pose object
  if (value.type === "Literal") return true; // initial="hidden"
  const e = value.type === "JSXExpressionContainer" ? value.expression : null;
  return Boolean(e && !(e.type === "Literal" && e.value === false) && e.type !== "JSXEmptyExpression");
}

const keptPageMotion = {
  meta: {
    type: "problem",
    docs: { description: "No framer-motion hidden start pose on a page that is kept alive on Back" },
    schema: [],
    messages: {
      pose:
        "framer-motion puts this element back in its `{{prop}}` pose every time a kept page is shown again (Back, MEH-3987), so it blinks and slides in again. Use components/FadeInSection.jsx, or `initial={false}`.",
    },
  },
  create(context) {
    let usesMotion = false;
    const found = [];
    return {
      // Any mention of the package as a string: import, export … from,
      // require() and a dynamic import() alike (the old grep keyed on the text).
      Literal(node) {
        if (MOTION_SOURCES.has(node.value)) usesMotion = true;
      },
      JSXAttribute(node) {
        const name = node.name && node.name.type === "JSXIdentifier" ? node.name.name : null;
        if (POSE_PROPS.has(name) && isPose(name, node.value)) found.push({ node, prop: name });
      },
      JSXSpreadAttribute(node) {
        if (node.argument.type !== "ObjectExpression") return;
        for (const p of node.argument.properties) {
          const key = p.type === "Property" && (p.key.name || p.key.value);
          if (POSE_PROPS.has(key) && !(key === "initial" && p.value.type === "Literal" && p.value.value === false)) {
            found.push({ node: p, prop: key });
          }
        }
      },
      "Program:exit"() {
        if (!usesMotion) return;
        for (const { node, prop } of found) context.report({ node, messageId: "pose", data: { prop } });
      },
    };
  },
};

const fileOf = (context) => (context.filename ?? context.getFilename()).replace(/\\/g, "/");
/** The path inside frontend/ (`lib/x.js`), so a checkout under /var/lib/… or a
 *  route folder named lib/ never reads as the frontend's own lib/. */
const frontendPath = (context) => {
  const f = fileOf(context);
  const i = f.lastIndexOf("/frontend/");
  return i >= 0 ? f.slice(i + "/frontend/".length) : f.replace(/^\.\//, "");
};
const attrName = (a) => (a.type === "JSXAttribute" && a.name.type === "JSXIdentifier" ? a.name.name : null);
const isStr = (n, v) => n && n.type === "Literal" && n.value === v;
/** `obj.prop`, `obj?.prop` or `obj["prop"]`. */
const memberIs = (n, obj, prop) =>
  n &&
  n.type === "MemberExpression" &&
  n.object.type === "Identifier" &&
  n.object.name === obj &&
  (n.computed ? isStr(n.property, prop) : n.property.name === prop);
const unchain = (n) => (n && n.type === "ChainExpression" ? n.expression : n);

/*
 * dialog-contract (MEH-3093 / MEH-3096). An element with aria-modal true needs
 * a name, and its file must trap focus (useDialogFocus, or its own Tab check)
 * and close on Escape. A <Dialog> from components/ui carries the trap and the
 * Escape itself, so it only has to be named. The trap and the Escape are asked
 * of the file, not of a fixed AST spot: they sit in an effect or a handler.
 */
const dialogContract = {
  meta: {
    type: "problem",
    docs: { description: "A modal dialog is named, traps focus and closes on Escape" },
    schema: [],
    messages: {
      name: "A modal dialog needs a name: aria-label or aria-labelledby (on <Dialog>, labelledBy or label).",
      focus: "This modal lets Tab walk out to the page behind. Use components/ui/Dialog.jsx, or hooks/useDialogFocus.",
      escape: "This modal does not close on Escape. Use components/ui/Dialog.jsx, or handle the \"Escape\" key.",
    },
  },
  create(context) {
    let trap = false;
    let esc = false;
    const modals = [];
    const callee = (n) => (n.callee.type === "Identifier" ? n.callee.name : null);
    return {
      CallExpression(n) {
        if (callee(n) === "useDialogFocus") trap = true;
        if (callee(n) === "useDialogEscape") esc = true;
      },
      BinaryExpression(n) {
        if (/^[!=]==?$/.test(n.operator) && (isStr(n.left, "Tab") || isStr(n.right, "Tab"))) trap = true;
      },
      Literal(n) {
        if (n.value === "Escape") esc = true;
      },
      JSXOpeningElement(n) {
        const attrs = n.attributes;
        const has = (...names) => attrs.some((a) => names.includes(attrName(a)));
        if (n.name.type === "JSXIdentifier" && n.name.name === "Dialog") {
          if (!has("labelledBy", "label")) context.report({ node: n, messageId: "name" });
          return;
        }
        const modal = attrs.find((a) => attrName(a) === "aria-modal");
        const v = modal && modal.value;
        const on = v && (isStr(v, "true") || (v.type === "JSXExpressionContainer" && v.expression.value === true));
        if (!on) return;
        if (!has("aria-label", "aria-labelledby")) context.report({ node: n, messageId: "name" });
        modals.push(n);
      },
      "Program:exit"() {
        for (const n of modals) {
          if (!trap) context.report({ node: n, messageId: "focus" });
          if (!esc) context.report({ node: n, messageId: "escape" });
        }
      },
    };
  },
};

/*
 * no-route-push-state (MEH-3463). history.pushState that writes another route
 * leaves Next holding one URL with another page's tree. A route change goes
 * through the router; a same-path query push is allowed only with an
 * eslint-disable line that says why.
 */
/** `history`, `window.history`, `document.defaultView.history`, …: any chain whose last name is `name`. */
const endsIn = (n, name) => {
  n = unchain(n);
  if (!n) return false;
  if (n.type === "Identifier") return n.name === name;
  if (n.type === "MemberExpression") return n.computed ? isStr(n.property, name) : n.property.name === name;
  return false;
};

/** A URL that stays on the current path: `location.pathname`, `${path}?${qs}`,
 *  `cond ? a : b` with both such, or a const whose value is one of those. */
function samePathUrl(n, scope, depth) {
  n = unchain(n);
  if (!n || depth > 4) return false;
  if (n.type === "MemberExpression") return !n.computed && n.property.name === "pathname" && endsIn(n.object, "location");
  if (n.type === "TemplateLiteral") return n.quasis[0].value.cooked === "" && n.expressions.length > 0 && samePathUrl(n.expressions[0], scope, depth + 1);
  if (n.type === "BinaryExpression" && n.operator === "+") return samePathUrl(n.left, scope, depth + 1);
  if (n.type === "ConditionalExpression") return samePathUrl(n.consequent, scope, depth + 1) && samePathUrl(n.alternate, scope, depth + 1);
  if (n.type === "Identifier") {
    let s = scope;
    let v = null;
    while (s && !v) {
      v = s.set.get(n.name);
      s = s.upper;
    }
    const def = v && v.defs.length === 1 ? v.defs[0] : null;
    if (!def || def.type !== "Variable" || def.parent.kind !== "const" || def.node.id.type !== "Identifier") return false;
    return samePathUrl(def.node.init, scope, depth + 1);
  }
  return false;
}

const noRoutePushState = {
  meta: {
    type: "problem",
    docs: { description: "Change route through the router, never history.pushState" },
    schema: [],
    messages: {
      push: "history.pushState behind Next's back leaves one URL with another page's tree (MEH-3463). Use router.push or <Link>; a query push on the same path (a URL built from location.pathname) is allowed.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      CallExpression(n) {
        const c = unchain(n.callee);
        if (!c || c.type !== "MemberExpression" || (c.computed ? !isStr(c.property, "pushState") : c.property.name !== "pushState")) return;
        if (!endsIn(c.object, "history")) return;
        const scope = sourceCode.getScope ? sourceCode.getScope(n) : context.getScope();
        if (samePathUrl(n.arguments[2], scope, 0)) return;
        context.report({ node: n, messageId: "push" });
      },
    };
  },
};

/*
 * date-format-owner (MEH-3060). Pages and components print dates through
 * lib/format-date.js (Israel time, one locale map, an Invalid-Date guard).
 * lib/ itself is the owner and is not checked here.
 */
const DATE_METHODS = new Set(["toLocaleDateString", "toLocaleTimeString"]);
const dateFormatOwner = {
  meta: {
    type: "problem",
    docs: { description: "Print a date through lib/format-date.js" },
    schema: [],
    messages: {
      date: "{{what}} prints a date in the viewer's time zone and locale, and «Invalid Date» on a bad value. Use formatDate / formatEventDate from @/lib/format-date.",
    },
  },
  create(context) {
    if (frontendPath(context).startsWith("lib/")) return {};
    return {
      CallExpression(n) {
        const c = unchain(n.callee);
        if (!c || c.type !== "MemberExpression" || c.computed) return;
        const name = c.property.name;
        if (DATE_METHODS.has(name)) context.report({ node: n, messageId: "date", data: { what: name } });
        // toLocaleString is also a number formatter: flag it on `new Date(value)` only.
        const o = c.object;
        if (name === "toLocaleString" && o.type === "NewExpression" && o.callee.name === "Date" && o.arguments.length) {
          context.report({ node: n, messageId: "date", data: { what: name } });
        }
      },
      NewExpression(n) {
        if (memberIs(n.callee, "Intl", "DateTimeFormat")) context.report({ node: n, messageId: "date", data: { what: "Intl.DateTimeFormat" } });
      },
    };
  },
};

/*
 * tel-href-owner (MEH-3461). One `tel:` builder, telHref in lib/contact-method.js.
 * A literal number (`"tel:+972…"`) is not a builder and is left alone.
 */
const startsTel = (n) =>
  (n.type === "Literal" && typeof n.value === "string" && n.value.startsWith("tel:")) ||
  (n.type === "TemplateLiteral" && n.quasis[0].value.cooked.startsWith("tel:"));
const telHrefOwner = {
  meta: {
    type: "problem",
    docs: { description: "Build a tel: link with telHref()" },
    schema: [],
    messages: { tel: "A hand-built tel: link dials the same number different ways. Use telHref from @/lib/contact-method." },
  },
  create(context) {
    if (frontendPath(context) === "lib/contact-method.js") return {};
    return {
      TemplateLiteral(n) {
        if (n.expressions.length && startsTel(n)) context.report({ node: n, messageId: "tel" });
      },
      BinaryExpression(n) {
        if (n.operator === "+" && startsTel(n.left)) context.report({ node: n, messageId: "tel" });
      },
    };
  },
};

/*
 * clipboard-owner (MEH-3064). lib/clipboard.js is the one place that writes to
 * the clipboard (catch, fallback, an honest answer). Any read of
 * navigator.clipboard, a `{ clipboard } = navigator`, or execCommand("copy")
 * elsewhere is a second copy of it.
 */
/** `{ clipboard } = navigator` (a declaration or an assignment). */
const takesClipboard = (pattern, value) =>
  pattern &&
  pattern.type === "ObjectPattern" &&
  endsIn(value, "navigator") &&
  pattern.properties.some((p) => p.key && (p.key.name === "clipboard" || p.key.value === "clipboard"));

const clipboardOwner = {
  meta: {
    type: "problem",
    docs: { description: "Write to the clipboard through lib/clipboard.js" },
    schema: [],
    messages: { clip: "A hand-written clipboard write ends up silent on failure, or says «הועתק» when nothing was copied. Use copyText / copyOrThrow from @/lib/clipboard." },
  },
  create(context) {
    if (frontendPath(context) === "lib/clipboard.js") return {};
    const report = (node) => context.report({ node, messageId: "clip" });
    return {
      MemberExpression(n) {
        const prop = n.computed ? (isStr(n.property, "clipboard") ? "clipboard" : null) : n.property.name;
        if (prop === "clipboard" && endsIn(n.object, "navigator")) report(n);
      },
      VariableDeclarator(n) {
        if (takesClipboard(n.id, n.init)) report(n);
      },
      AssignmentExpression(n) {
        if (takesClipboard(n.left, n.right)) report(n);
      },
      CallExpression(n) {
        const c = unchain(n.callee);
        if (c && c.type === "MemberExpression" && c.property.name === "execCommand" && isStr(n.arguments[0], "copy")) report(n);
      },
    };
  },
};

/*
 * map-attribution (MEH-1633). attributionControl={false} on a Leaflet map
 * deletes the control that TileLayer's `attribution` feeds: OSM tiles with no
 * attribution breach the ODbL and risk the domain being blocked.
 */
const mapAttribution = {
  meta: {
    type: "problem",
    docs: { description: "Never switch off the Leaflet attribution control" },
    schema: [],
    messages: { off: "attributionControl={false} removes the map's OSM attribution (ODbL). Delete the prop; react-leaflet defaults it to true." },
  },
  create(context) {
    return {
      JSXAttribute(n) {
        if (attrName(n) !== "attributionControl" || !n.value || n.value.type !== "JSXExpressionContainer") return;
        const e = n.value.expression;
        if (e.type === "Literal" && !e.value) context.report({ node: n, messageId: "off" });
      },
    };
  },
};

export default {
  meta: { name: "structural" },
  rules: {
    "producer-path-owner": producerPathOwner,
    "kept-page-motion": keptPageMotion,
    "dialog-contract": dialogContract,
    "no-route-push-state": noRoutePushState,
    "date-format-owner": dateFormatOwner,
    "tel-href-owner": telHrefOwner,
    "clipboard-owner": clipboardOwner,
    "map-attribution": mapAttribution,
  },
};
