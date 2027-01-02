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
 * History:  MEH-3531 (creation; supplements the existing guards in
 *           __tests__/ProducerPathGuard.test.js and
 *           scripts/checks/kept-page-motion-guard.sh). The six follow-up
 *           AST checks also supplement, not replace, the legacy scans.
 */
import { splitLocale } from "../i18n/languages.js";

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
    const filename = (context.filename ?? context.getFilename()).replace(/\\/g, "/");
    if (filename.endsWith("lib/producer-path.js")) return {};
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

/** The path a router call goes to, when it is written in place: "/x", `/x/${y}`, a ? "/x" : b, producerPath(…). */
function isBarePath(node) {
  if (!node) return false;
  if (node.type === "ConditionalExpression") return isBarePath(node.consequent) || isBarePath(node.alternate);
  if (node.type === "CallExpression") return node.callee.name === "producerPath";
  const text = node.type === "TemplateLiteral" ? node.quasis[0].value.cooked : node.value;
  return typeof text === "string" && text.startsWith("/") && !splitLocale(text).prefix;
}

// MEH-4467: MEH-2578/2579 moved every Link to @/i18n/navigation; the same loss
// of "/en" stayed in router.push() for ten more files, because nothing looked.
// Blind spot: a path that arrives in a variable, a router passed as a prop,
// `location.href = `, and next/navigation's redirect().
const localeRouter = {
  meta: {
    type: "problem",
    docs: { description: "A link or a router call to a page keeps the reader's language" },
    schema: [],
    messages: {
      link: "next/link drops /en. Import Link from @/i18n/navigation.",
      assign: "window.location adds no /en: an English reader lands on the Hebrew page. Use the router from @/i18n/navigation, or loginHrefBackHere() for the login page.",
      push: "next/navigation's router drops /en: an English reader lands on the Hebrew page. Import useRouter from @/i18n/navigation.",
    },
  },
  create(context) {
    let plainRouter = false;
    return {
      ImportDeclaration(node) {
        if (node.source.value === "next/link") context.report({ node, messageId: "link" });
        if (node.source.value === "next/navigation" && node.specifiers.some((s) => s.imported?.name === "useRouter")) plainRouter = true;
      },
      CallExpression(node) {
        const { callee } = node;
        if (callee.type === "MemberExpression" && /^(assign|replace)$/.test(callee.property.name) && (callee.object.property ?? callee.object).name === "location") {
          const [to] = node.arguments;
          if (isBarePath(to) || to?.callee?.name === "loginLinkBackHere") context.report({ node, messageId: "assign" });
          return;
        }
        if (!plainRouter || callee.type !== "MemberExpression" || !/^(push|replace)$/.test(callee.property.name)) return;
        if (!/router$/i.test(callee.object.name ?? "")) return;
        if (isBarePath(node.arguments[0])) context.report({ node, messageId: "push" });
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
      TemplateLiteral(node) {
        if (node.expressions.length === 0 && MOTION_SOURCES.has(node.quasis[0].value.cooked)) usesMotion = true;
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
    docs: { description: "A modal dialog is named, traps focus and closes on Escape and on the phone's Back" },
    schema: [],
    messages: {
      name: "A modal dialog needs a name: aria-label or aria-labelledby (on <Dialog>, labelledBy or label).",
      focus: "This modal lets Tab walk out to the page behind. Use components/ui/Dialog.jsx, or hooks/useDialogFocus.",
      escape: "This modal does not close on Escape. Use components/ui/Dialog.jsx, or handle the \"Escape\" key.",
      back: "The phone's Back leaves the page instead of closing this. Use components/ui/Dialog.jsx, or useBackCloses from @/lib/use-back-closes.",
    },
  },
  create(context) {
    let trap = false;
    let esc = false;
    let back = false;
    const modals = [];
    // MEH-4467: what covers the page on a phone. A dialog (also one that is
    // modal only as a phone sheet), or a dimmed page behind a panel that has
    // no dialog role. Not seen: a bottom panel with neither.
    const covers = [];
    const isTrue = (v) =>
      Boolean(v) &&
      (isStr(v, "true") || v.value === true ||
        (v.type === "JSXExpressionContainer" && isTrue(v.expression)) ||
        (v.type === "ConditionalExpression" && (isTrue(v.consequent) || isTrue(v.alternate))) ||
        (v.type === "LogicalExpression" && isTrue(v.right)));
    const callee = (n) => (n.callee.type === "Identifier" ? n.callee.name : null);
    return {
      CallExpression(n) {
        if (callee(n) === "useDialogFocus") trap = true;
        if (callee(n) === "useDialogEscape") esc = true;
        if (callee(n) === "useBackCloses" || callee(n) === "useBackClosesBelow") back = true;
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
        const host = n.name.type === "JSXIdentifier" && /^[a-z]/.test(n.name.name);
        const modal = attrs.find((a) => attrName(a) === "aria-modal");
        const role = attrs.find((a) => attrName(a) === "role");
        const className = attrs.find((a) => attrName(a) === "className");
        const scrim = className && /\benter-scrim\b/.test(context.sourceCode.getText(className));
        if (scrim || (modal && isTrue(modal.value)) || (host && role && isStr(role.value, "dialog"))) covers.push(n);
        const v = modal && modal.value;
        const on = v && (isStr(v, "true") || (v.type === "JSXExpressionContainer" && v.expression.value === true));
        if (!on) return;
        if (!has("aria-label", "aria-labelledby")) context.report({ node: n, messageId: "name" });
        modals.push(n);
      },
      "Program:exit"() {
        // One message per file: the hook is called once for all of them.
        if (covers.length && !back) context.report({ node: covers[0], messageId: "back" });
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
 * through the router; a same-path push is allowed only in the owners below,
 * once each, with an address built from the browser's own pathname:
 * ProducersClient (a category pick, MEH-1084), lib/use-history-step.js (a
 * step of one screen) and lib/use-back-closes.js (an open overlay's entry on
 * the very same address) — Sapir 22/12, the phone's Back.
 */
/** `history`, `window.history`, `document.defaultView.history`, …: any chain whose last name is `name`. */
const memberName = (n) =>
  n.computed ? (n.property.type === "Literal" ? n.property.value : null) : n.property.name;
const endsIn = (n, name) => {
  n = unchain(n);
  if (!n) return false;
  return n.type === "Identifier" ? n.name === name : n.type === "MemberExpression" && memberName(n) === name;
};
const QUERY_PUSH_OWNERS = new Set(["components/ProducersClient.jsx", "lib/use-history-step.js", "lib/use-back-closes.js"]);

function bindingOf(sourceCode, node) {
  let scope = sourceCode.getScope(node);
  while (scope) {
    const variable = scope.set.get(node.name);
    if (variable) return variable;
    scope = scope.upper;
  }
  return null;
}

// A bounded const/conditional derivation of the browser's own pathname.
// Any appended text must start with the query delimiter, not a route suffix.
function samePathUrl(n, sourceCode, depth) {
  n = unchain(n);
  if (!n || depth > 5) return false;
  if (n.type === "MemberExpression") {
    const loc = unchain(n.object);
    // `href` is the address on screen itself: the same path by definition.
    return (memberName(n) === "pathname" || memberName(n) === "href") && memberIs(loc, "window", "location")
      && !bindingOf(sourceCode, loc.object)?.defs.length;
  }
  if (n.type === "TemplateLiteral") {
    return n.quasis[0].value.cooked === "" && n.expressions.length > 0
      && n.quasis[1].value.cooked?.startsWith("?") && samePathUrl(n.expressions[0], sourceCode, depth + 1);
  }
  if (n.type === "BinaryExpression" && n.operator === "+") {
    return n.right.type === "Literal" && typeof n.right.value === "string" && n.right.value.startsWith("?")
      && samePathUrl(n.left, sourceCode, depth + 1);
  }
  if (n.type === "ConditionalExpression") {
    return samePathUrl(n.consequent, sourceCode, depth + 1) && samePathUrl(n.alternate, sourceCode, depth + 1);
  }
  if (n.type === "Identifier") {
    const variable = bindingOf(sourceCode, n);
    const def = variable?.defs.length === 1 ? variable.defs[0] : null;
    if (!def || def.type !== "Variable" || def.parent.kind !== "const" || def.node.id.type !== "Identifier") return false;
    return samePathUrl(def.node.init, sourceCode, depth + 1);
  }
  return false;
}

const noRoutePushState = {
  meta: {
    type: "problem",
    docs: { description: "Change route through the router, never history.pushState" },
    schema: [],
    messages: {
      push: "Use router.push or <Link> (MEH-3463); a same-path push is allowed only once in each owner of QUERY_PUSH_OWNERS.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    let usedException = false;
    return {
      CallExpression(n) {
        const c = unchain(n.callee);
        if (!c || c.type !== "MemberExpression" || memberName(c) !== "pushState" || !endsIn(c.object, "history")) return;
        if (QUERY_PUSH_OWNERS.has(frontendPath(context)) && !usedException && samePathUrl(n.arguments[2], sourceCode, 0)) {
          usedException = true;
          return;
        }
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
        if (!c || c.type !== "MemberExpression") return;
        const name = memberName(c);
        if (memberIs(c, "Intl", "DateTimeFormat")) {
          context.report({ node: n, messageId: "date", data: { what: "Intl.DateTimeFormat" } });
        }
        if (DATE_METHODS.has(name)) context.report({ node: n, messageId: "date", data: { what: name } });
        // toLocaleString is also a number formatter: flag it on `new Date(value)` only.
        const o = c.object;
        if (name === "toLocaleString" && o.type === "NewExpression" && o.callee.name === "Date" && o.arguments.length) {
          context.report({ node: n, messageId: "date", data: { what: name } });
        }
      },
      NewExpression(n) {
        if (memberIs(unchain(n.callee), "Intl", "DateTimeFormat")) context.report({ node: n, messageId: "date", data: { what: "Intl.DateTimeFormat" } });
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
  (n.type === "TemplateLiteral" && n.quasis[0].value.cooked?.startsWith("tel:"));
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
        if (n.operator === "+" && (startsTel(n.left) || trailingText(n.left).endsWith("tel:"))) context.report({ node: n, messageId: "tel" });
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
    let usedException = false;
    return {
      MemberExpression(n) {
        const prop = n.computed ? (isStr(n.property, "clipboard") ? "clipboard" : null) : n.property.name;
        if (prop !== "clipboard" || !endsIn(n.object, "navigator")) return;
        // The single synchronous ClipboardItem claim-flow probe is still
        // covered by ClipboardGuard's exact source count. Never exempt the file.
        const p = n.parent;
        const probe = p.type === "ConditionalExpression" && p.consequent === n
          && p.parent.type === "VariableDeclarator" && p.parent.init === p
          && p.test.type === "BinaryExpression" && p.test.operator === "!=="
          && p.test.left.type === "UnaryExpression" && p.test.left.operator === "typeof"
          && p.test.left.argument.type === "Identifier" && p.test.left.argument.name === "navigator"
          && isStr(p.test.right, "undefined")
          && p.alternate.type === "Identifier" && p.alternate.name === "undefined"
          && n.object.type === "Identifier" && n.object.name === "navigator";
        if (frontendPath(context) === "app/[locale]/admin/producers/AdminDraftClaimActions.jsx" && !usedException && probe) {
          usedException = true;
          return;
        }
        report(n);
      },
      VariableDeclarator(n) {
        if (takesClipboard(n.id, n.init)) report(n);
      },
      AssignmentExpression(n) {
        if (takesClipboard(n.left, n.right)) report(n);
      },
      CallExpression(n) {
        const c = unchain(n.callee);
        if (c && c.type === "MemberExpression" && memberName(c) === "execCommand" && isStr(n.arguments[0], "copy")) report(n);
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
        if (e.type === "Literal" && e.value === false) context.report({ node: n, messageId: "off" });
      },
    };
  },
};

/**
 * MEH-4467: a page that says "not found" / "the link is not valid" on ANY failed
 * read tells a visitor on a weak connection that the thing does not exist.
 * Reported: a `.catch(…)` (or the rejection handler of `.then`) that never looks
 * at its error and sets the missing state: setNotFound(true) · setX("invalid") ·
 * setX(null) where the file shows not-found or invalid-link words under a test of `x` ·
 * setError(t("…not_found")).
 * Not seen: a hook whose words live in another file, `await` in try/catch with
 * the error unused, words that go by another key.
 */
const MISSING_SETTER = /^set(NotFound|Missing|Invalid|Gone|Dead)$/;
const MISSING_WORD = /^(invalid|missing|not[_-]?found|gone|dead)$/i;
const MISSING_COPY = /(^|[._])(not_found|invalid)([._]|$)/;

const failedIsNotMissing = {
  meta: {
    type: "problem",
    docs: { description: "A failed read is not shown as not-found" },
    schema: [],
    messages: {
      missing:
        "Any failure (no connection, 429, 5xx) is shown here as «not found». Ask `isRefusal(err)` (lib/errors.js) and show components/LoadFailedPage.jsx or ui/ListLoadError.jsx for the rest.",
    },
  },
  create(context) {
    /** The names the not-found words depend on: `if (!event) return … t("not_found")`. */
    const testedNames = new Set();
    const setsNull = [];
    const walk = (node, see) => {
      if (!node || typeof node.type !== "string") return;
      see(node);
      for (const key of context.sourceCode.visitorKeys[node.type] ?? []) for (const child of [node[key]].flat()) walk(child, see);
    };
    /** The setter calls inside a handler, nested functions included. */
    const settersIn = (root) => {
      const calls = [];
      walk(root, (node) => {
        if (node.type === "CallExpression" && node.callee.type === "Identifier") calls.push(node);
      });
      return calls;
    };
    /** `(err) => …` that never mentions `err` looks at it no more than `() => …`. */
    const readsItsError = (handler) => {
      const [param] = handler.params;
      if (param?.type !== "Identifier") return Boolean(param);
      let read = false;
      walk(handler.body, (node) => {
        if (node.type === "Identifier" && node.name === param.name) read = true;
      });
      return read;
    };
    const readTests = (copy) => {
      for (let node = copy.parent; node; node = node.parent) {
        const test = node.test ?? (node.type === "LogicalExpression" ? node.left : null);
        if (test) walk(test, (n) => n.type === "Identifier" && testedNames.add(n.name.toLowerCase()));
      }
    };
    const check = (handler) => {
      if (!/^(Arrow)?FunctionExpression$/.test(handler?.type ?? "") || readsItsError(handler)) return;
      for (const call of settersIn(handler.body)) {
        const arg = call.arguments[0];
        if (arg?.type === "CallExpression" && /^set[A-Z]/.test(call.callee.name) && /(^|[._])not_found$/.test(arg.arguments[0]?.value ?? "")) {
          context.report({ node: call, messageId: "missing" });
        }
        if (arg?.type !== "Literal") continue;
        const { name } = call.callee;
        if (arg.value === true && MISSING_SETTER.test(name)) context.report({ node: call, messageId: "missing" });
        else if (typeof arg.value === "string" && /^set[A-Z]/.test(name) && MISSING_WORD.test(arg.value)) context.report({ node: call, messageId: "missing" });
        else if (arg.value === null && arg.raw === "null" && /^set[A-Z]/.test(name)) setsNull.push(call);
      }
    };
    return {
      CallExpression(node) {
        const { callee } = node;
        if (/^t[A-Z]?\w*$/.test(callee.name ?? "") && typeof node.arguments[0]?.value === "string" && MISSING_COPY.test(node.arguments[0].value)) readTests(node);
        if (callee.type !== "MemberExpression") return;
        if (callee.property.name === "catch") check(node.arguments[0]);
        if (callee.property.name === "then") check(node.arguments[1]);
      },
      "Program:exit"() {
        for (const node of setsNull) {
          if (testedNames.has(node.callee.name.slice("set".length).toLowerCase())) context.report({ node, messageId: "missing" });
        }
      },
    };
  },
};

/*
 * chip-row-gate (MEH-3128, as an AST rule since MEH-3531). Sapir 14/11: «למה
 * להציג סינונים שלא מביאים לשום מקום». Every element that is handed a
 * `chips` row says, next to the row, how a chip with no results is kept off
 * it: `data-chip-gate="<gate>"` names one of the gates below, which the file must use;
 * `data-chip-gate="prop"` passes on the component's own `chips` prop, gated where the
 * parent hands it over; `data-chip-gate="none: <reason>"` is a row that is not a
 * filter. A data- attribute because TypeScript does not check dashed
 * attributes against a component's props and no chip component forwards it to
 * the DOM. This replaced a registry keyed on variable names
 * (ChipRowGateGuard.test.js), which every rename broke.
 */
const CHIP_GATES = new Set([
  "dropZeroChips", // lib/chip-gate.js: counted rows
  "visibleAxisChips", // lib/producer-filters.js: business filters (MEH-2767)
  "visibleCategoryChips", // lib/event-category-gate.js and useMapFilters (MEH-3124)
  "visibleCategories", // categories with a live business (MEH-2131), useCategoryChips
  "visibleToggleChips", // useMapFilters: map toggles gated on the mount snapshot
]);
const chipRowGate = {
  meta: {
    type: "problem",
    docs: { description: "A chip row says how a chip with no results is kept off it" },
    schema: [],
    messages: {
      missing: "This element gets a chips row but no data-chip-gate=\"…\". Pass the chips through a gate ({{gates}}) and write its name, or data-chip-gate=\"none: <reason>\" for a row that is not a filter.",
      notString: "data-chip-gate= must be a plain string.",
      unknownGate: "\"{{value}}\" is not a chip gate. Use one of {{gates}}, \"prop\" or \"none: <reason>\".",
      gateUnused: "data-chip-gate=\"{{value}}\" but this file never names {{value}}: the row is not gated where it says.",
      notAProp: "data-chip-gate=\"prop\" is for passing on this component's own chips prop; this chips value is not one.",
      noReason: "data-chip-gate=\"none: …\" needs a reason longer than 10 characters.",
      inline: "A gated chips row must be a name, a gate call or NAME.map(…), not an inline array or expression: give the gated chips a name.",
    },
  },
  create(context) {
    const { sourceCode } = context;
    const names = new Set();
    const pending = [];
    return {
      Identifier(n) {
        names.add(n.name);
      },
      JSXOpeningElement(el) {
        const chips = el.attributes.find((a) => attrName(a) === "chips");
        if (!chips) return;
        const gated = el.attributes.find((a) => attrName(a) === "data-chip-gate");
        const gates = [...CHIP_GATES].join(", ");
        if (!gated) return context.report({ node: chips, messageId: "missing", data: { gates } });
        if (!gated.value || gated.value.type !== "Literal" || typeof gated.value.value !== "string") {
          return context.report({ node: gated, messageId: "notString" });
        }
        const value = gated.value.value.trim();
        if (value.startsWith("none:")) {
          if (value.slice(5).trim().length <= 10) context.report({ node: gated, messageId: "noReason" });
          return;
        }
        if (value === "prop") {
          const e = chips.value && chips.value.type === "JSXExpressionContainer" ? chips.value.expression : null;
          const v = e && e.type === "Identifier" ? bindingOf(sourceCode, e) : null;
          let fn = el.parent;
          while (fn && !/Function/.test(fn.type)) fn = fn.parent;
          // The component's own props: its first parameter, not a callback's.
          // A function handed to a call (`.map(cb)`) is a callback, not a component.
          const own = v && fn && fn.parent.type !== "CallExpression" && v.defs.some((d) => d.type === "Parameter" && d.node === fn && fn.params[0] && d.name.range[0] >= fn.params[0].range[0] && d.name.range[1] <= fn.params[0].range[1]);
          if (!own) context.report({ node: gated, messageId: "notAProp" });
          return;
        }
        if (!CHIP_GATES.has(value)) return context.report({ node: gated, messageId: "unknownGate", data: { value, gates } });
        const e = chips.value && chips.value.type === "JSXExpressionContainer" ? chips.value.expression : null;
        const plain =
          e &&
          (e.type === "Identifier" ||
            (e.type === "CallExpression" &&
              (e.callee.type === "Identifier" ||
                (e.callee.type === "MemberExpression" && e.callee.object.type === "Identifier" && !e.callee.computed && e.callee.property.name === "map"))));
        if (!plain) return context.report({ node: chips, messageId: "inline" });
        pending.push({ node: gated, value });
      },
      "Program:exit"() {
        for (const { node, value } of pending) {
          if (!names.has(value)) context.report({ node, messageId: "gateUnused", data: { value } });
        }
      },
    };
  },
};

/*
 * saved-city-render (MEH-3857, as an AST rule since MEH-3531). The city a
 * visitor saved lives in her browser only, so whatever it paints moves after
 * the load. lib/use-user-city.js hands out no city by default: a component
 * reads it with readUserCity() when she taps. Two ways back to painting it are
 * reported, and pass only with an eslint-disable that says why nothing moves:
 *   - importing useUserCityInRender (also a whole-module import or re-export);
 *   - calling readUserCity(), or handing it to a hook, while rendering: in the
 *     body of a component or hook, or in a callback of useState / useMemo /
 *     useEffect … (an effect paints after the load too).
 * This replaced a list of files (SavedCityConsumersGuard.test.js), which had
 * the home page down as «applied only when she taps» while it also painted.
 * Not seen: readUserCity() inside a helper that a component calls in render.
 */
const CITY_MODULE = /(^|\/)use-user-city(\.js)?$/;
const RUNS_INLINE = new Set(["map", "flatMap", "filter", "find", "findIndex", "some", "every", "reduce", "forEach", "sort"]);
const calleeName = (call) => {
  const c = unchain(call.callee);
  return c.type === "Identifier" ? c.name : c.type === "MemberExpression" && !c.computed ? c.property.name : "";
};
const savedCityRender = {
  meta: {
    type: "problem",
    docs: { description: "The saved city is read on a tap, not painted after the load" },
    schema: [],
    messages: {
      render: "The saved city is unknown to the server, so what it paints moves after the load. Read it with readUserCity() inside the tap handler, or use <CitySearch suggestSavedCity>. If nothing can move, add eslint-disable-next-line structural/saved-city-render -- <why>.",
      readInRender: "readUserCity() runs while rendering (or in an effect), so what it paints moves after the load. Call it inside the tap handler. If nothing can move, add eslint-disable-next-line structural/saved-city-render -- <why>.",
    },
  },
  create(context) {
    const reads = new Set();
    const isFn = (n) => /Function/.test(n.type);
    const enclosing = (n) => {
      let p = n.parent;
      while (p && !isFn(p)) p = p.parent;
      return p;
    };
    const duringRender = (node) => {
      for (let fn = enclosing(node); fn; fn = enclosing(fn)) {
        const parent = fn.parent;
        if (parent.type === "CallExpression") {
          const name = calleeName(parent);
          const inline = parent.callee === fn || RUNS_INLINE.has(name);
          if (inline) continue;
          // useCallback hands back a handler; every other hook runs its callback.
          return name !== "useCallback" && /^(use[A-Z]|memo$|forwardRef$)/.test(name);
        }
        if (parent.type === "ExportDefaultDeclaration" && !fn.id) return true;
        const name = fn.id ? fn.id.name : parent.type === "VariableDeclarator" && parent.id.type === "Identifier" ? parent.id.name : "";
        return /^(use)?[A-Z]/.test(name);
      }
      return false;
    };
    const wholeModule = (n) => {
      if (n.source && CITY_MODULE.test(n.source.value)) context.report({ node: n, messageId: "render" });
    };
    return {
      ImportDeclaration(n) {
        if (!CITY_MODULE.test(n.source.value)) return;
        for (const s of n.specifiers) {
          const name = s.type === "ImportSpecifier" ? s.imported.name ?? s.imported.value : null;
          if (name === "useUserCityInRender" || s.type === "ImportNamespaceSpecifier") context.report({ node: s, messageId: "render" });
          if (name === "readUserCity") for (const v of context.sourceCode.getDeclaredVariables(s)) reads.add(v);
        }
      },
      ExportNamedDeclaration: wholeModule,
      ExportAllDeclaration: wholeModule,
      "Program:exit"() {
        for (const v of reads) {
          for (const { identifier: id } of v.references) {
            const call = id.parent.type === "CallExpression" ? id.parent : null;
            const called = call && call.callee === id;
            const toHook = call && !called && /^use[A-Z]/.test(calleeName(call));
            if (toHook || (called && duringRender(call))) context.report({ node: id, messageId: "readInRender" });
          }
        }
      },
    };
  },
};

/**
 * A scroll from code with a literal "smooth" beats the CSS off-switch in
 * globals.css, so it glides for a visitor who asked for less motion (MEH-4467).
 * Leaflet's flyTo has the same blind spot. Only the literal is seen: a caller
 * that reads the setting itself, or passes the value in a variable, is left alone.
 */
const reducedMotionScroll = {
  meta: {
    type: "problem",
    docs: { description: "A gliding scroll asks scrollBehavior(), never a literal \"smooth\"" },
    schema: [],
    messages: {
      literal: 'behavior: "smooth" ignores reduced motion. Use scrollBehavior() from @/lib/reduced-motion.',
      flight: "Leaflet's flyTo ignores reduced motion. Pass animate: !prefersReducedMotion() from @/lib/reduced-motion.",
    },
  },
  create(context) {
    return {
      Property(node) {
        const key = node.key.type === "Identifier" && !node.computed ? node.key.name : node.key.value;
        if (key === "behavior" && node.value.type === "Literal" && node.value.value === "smooth") {
          context.report({ node, messageId: "literal" });
        }
      },
      // Leaflet's flyTo(latlng, zoom, options) animates unless animate is false.
      CallExpression(node) {
        if (node.callee.type !== "MemberExpression" || node.callee.property.name !== "flyTo") return;
        const options = node.arguments[2];
        const says = options?.type === "ObjectExpression"
          ? options.properties.some((p) => p.type !== "Property" || p.key.name === "animate" || p.key.value === "animate")
          : Boolean(options);
        if (!says) context.report({ node, messageId: "flight" });
      },
    };
  },
};

/**
 * A row of cards that a finger swipes on a phone and that turns into a grid on
 * a computer breaks into a second line there, or hides the cards that do not
 * fit (MEH-4467: five rows on the site did one or the other). CardRail is the
 * row; a page's full list is a grid at every width and is left alone.
 * Seen: the two classes in one string or template. Not seen: classes joined
 * from variables, and a row that wraps (`md:flex-wrap`, right for chips); e2e/flows/69-viewport-parity.spec.ts measures those.
 */
const cardRailOwner = {
  meta: {
    type: "problem",
    docs: { description: "A swiped row of cards is CardRail at every width" },
    schema: [],
    messages: {
      wraps: "A swiped row that becomes a grid breaks into a second line on a computer. Use CardRail from @/components/ui/CardRail.",
      hides: "This hides cards on a wide screen that a phone shows. Use CardRail from @/components/ui/CardRail.",
      width: "CardRail owns how wide a card in a row is. Use its size, small or large, not a width of this row's own.",
    },
  },
  create(context) {
    const check = (node, text) => {
      if (/(^|\s)(max-(sm|md|lg|xl):)?overflow-x-(auto|scroll)(\s|$)/.test(text) && /(^|\s)(sm|md|lg|xl|2xl):grid(\s|$)/.test(text)) {
        context.report({ node, messageId: "wraps" });
      }
      if (/(^|\s)(sm|md|lg|xl|2xl):\[&:nth-child\(n\+\d+\)\]:hidden(\s|$)/.test(text)) {
        context.report({ node, messageId: "hides" });
      }
      if (/(^|\s|:)auto-cols-\[(?!minmax)/.test(text) && !/components\/ui\/CardRail\.jsx$/.test(context.filename.replace(/\\/g, "/"))) {
        context.report({ node, messageId: "width" });
      }
    };
    return {
      Literal(node) {
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateLiteral(node) {
        check(node, node.quasis.map((q) => q.value.cooked).join(" "));
      },
    };
  },
};

export default {
  meta: { name: "structural" },
  rules: {
    "locale-router": localeRouter,
    "producer-path-owner": producerPathOwner,
    "kept-page-motion": keptPageMotion,
    "dialog-contract": dialogContract,
    "no-route-push-state": noRoutePushState,
    "date-format-owner": dateFormatOwner,
    "tel-href-owner": telHrefOwner,
    "clipboard-owner": clipboardOwner,
    "map-attribution": mapAttribution,
    "failed-is-not-missing": failedIsNotMissing,
    "chip-row-gate": chipRowGate,
    "saved-city-render": savedCityRender,
    "reduced-motion-scroll": reducedMotionScroll,
    "card-rail-owner": cardRailOwner,
  },
};
