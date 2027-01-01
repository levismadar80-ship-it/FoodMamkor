/**
 * Module:   design-system (local ESLint plugin)
 * Purpose:  Flag a hand-written basic element outside `components/ui/`, so a
 *           page builds from the shared owner instead of re-styling a raw tag.
 *           Modelled on Atlassian's `@atlaskit/eslint-plugin-design-system`
 *           (`no-html-button`, `no-html-select`, `no-placeholder`,
 *           `no-readonly-or-disabled-inputs` …), adapted to this repo's owners.
 * Does NOT: block anything by itself. Every rule is "warn"; the gate is
 *           `scripts/checks/eslint-ratchet.mjs` (GATED `design-system/`), where
 *           each rule's total may only go down.
 *           Does NOT cover a raw text <input> (owned by
 *           `__tests__/HandWrittenRatchet.test.js`) or a raw <img>
 *           (`@next/next/no-img-element`, already gated) — one owner per fact.
 *           `no-html-button` counts EVERY raw <button>; ButtonPrimitiveGuard
 *           keeps its narrower job (a raw button wearing the primary / danger /
 *           outlined recipe, per file). When the codemod brings those files to
 *           zero, that guard's ALLOWED list empties and it can be retired.
 * Blind spots (known, accepted): a non-literal `type` (`type={t}`) is not a
 *           checkbox or radio to these rules; a member-expression tag
 *           (`<motion.button>`) is not a raw element. `no-raw-color-style`
 *           reads only an object written inside `style={…}`: not a variable
 *           (`style={styles}`), a spread, an SVG `fill="…"` attribute, or a
 *           colour inside a longer value (`border`, `boxShadow`, `outline`).
 * Related:  frontend/components/CLAUDE.md «Shared components» (the owner table
 *           each message points at); eslint.config.mjs (wiring + ui/ exemption).
 * History:  MEH-3829 (creation, parent MEH-3826). MEH-3955: `no-html-time`.
 *           Date pickers unified (15/12): `no-html-date`.
 *           MEH-4474: `no-raw-color-style` (a colour in the style prop).
 *           MEH-4480: `dashboard-page-template`.
 *           27/12/2026 (MEH-4467): `no-side-stripe`.
 *           30/12/2026 (MEH-4467): `no-label-pill`.
 *           01/01/2027 (MEH-4821): `no-html-file`.
 *           1/1/2027 (MEH-4821): `no-hand-look`.
 */

/** Read a JSX attribute by name, or undefined. */
function attr(node, name) {
  return node.attributes.find((a) => a.type === "JSXAttribute" && a.name && a.name.name === name);
}

/** The literal string of an attribute (`type="checkbox"` or `type={"checkbox"}`), or null. */
function literal(a) {
  if (!a || !a.value) return null;
  if (a.value.type === "Literal") return String(a.value.value);
  const e = a.value.type === "JSXExpressionContainer" ? a.value.expression : null;
  if (e && e.type === "Literal") return String(e.value);
  if (e && e.type === "TemplateLiteral" && e.expressions.length === 0) return e.quasis[0].value.cooked;
  return null;
}

/** `disabled` / `disabled={true}` — a field that is off by design, not while saving. */
function alwaysTrue(a) {
  if (!a) return false;
  if (a.value === null) return true;
  const e = a.value.type === "JSXExpressionContainer" ? a.value.expression : null;
  return Boolean(e && e.type === "Literal" && e.value === true);
}

function tagName(node) {
  return node.name && node.name.type === "JSXIdentifier" ? node.name.name : null;
}

/**
 * One rule per element. `match(node)` decides whether this opening element is
 * the raw tag the rule is about.
 */
function elementRule(description, owner, match) {
  return {
    meta: {
      type: "suggestion",
      docs: { description },
      schema: [],
      messages: { raw: `${description}. Use ${owner} (frontend/components/CLAUDE.md «Shared components»).` },
    },
    create(context) {
      return {
        JSXOpeningElement(node) {
          if (match(node)) context.report({ node, messageId: "raw" });
        },
      };
    },
  };
}

const inputOfType = (types) => (node) => {
  if (tagName(node) !== "input") return false;
  return types.has(literal(attr(node, "type")) || "");
};

const FIELD_TAGS = new Set(["input", "textarea", "select", "Input", "EmailField", "PhoneField", "Textarea", "Select"]);
const LABEL_PROPS = ["label", "aria-label", "aria-labelledby"];

function insideLabel(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === "JSXElement" && tagName(p.openingElement) === "label") return true;
  }
  return false;
}

// The unify sweep (24/12): 130 screens wrote the white box by hand, with two
// corner sizes. Not seen: a className kept in a constant, or a box whose border
// colour changes with a status and is built outside the className.
const isWhiteBox = (classes) =>
  classes.some((c) => /^bg-surface(-card)?$/.test(c)) &&
  classes.includes("border") &&
  classes.some((c) => /^rounded-(md|lg)$/.test(c)) &&
  classes.some((c) => /^p-[456]$/.test(c)) &&
  !classes.some((c) => /^(absolute|fixed)$/.test(c));
const noHtmlCard = {
  meta: {
    type: "suggestion",
    docs: { description: "A white box (ground, border, corners, padding) written by hand" },
    schema: [],
    messages: { hand: "A hand-written white box. Use ui/Card (as, padding, tone); `node scripts/codemods/card.mjs <file>` moves it." },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const value = /^[a-z]/.test(tagName(node) ?? "") && attr(node, "className")?.value;
        if (!value) return;
        const e = value.type === "JSXExpressionContainer" ? value.expression : value;
        const text = e.type === "Literal" ? String(e.value) : e.type === "TemplateLiteral" ? e.quasis.map((q) => q.value.cooked).join(" ") : "";
        if (isWhiteBox(text.split(/\s+/))) context.report({ node, messageId: "hand" });
      },
    };
  },
};

// The unify sweep (24/12): six screens glued the sign to a number by hand, so a
// change of the price form in lib/utils.js missed them. lib/ owns the form.
const noHandPrice = {
  meta: {
    type: "suggestion",
    docs: { description: "A price put together by hand from a number and the currency sign" },
    schema: [],
    messages: {
      glue: "A price is written by its owner: formatPrice / formatAgorot (lib/money.js), or orderSumText (lib/product-orders.js) for an order's sum. Do not glue MARKET.currencySymbol to a number.",
    },
  },
  create(context) {
    if (/(?:^|\/)(?:lib|__tests__|e2e)\//.test((context.filename ?? context.getFilename()).replace(/\\/g, "/"))) return {};
    const isSign = (n) => n.type === "MemberExpression" && !n.computed && n.property.name === "currencySymbol";
    return {
      TemplateLiteral(node) {
        if (node.expressions.length > 1 && node.expressions.some(isSign)) context.report({ node, messageId: "glue" });
      },
      BinaryExpression(node) {
        if (node.operator === "+" && (isSign(node.left) || isSign(node.right))) context.report({ node, messageId: "glue" });
      },
    };
  },
};

const noPlaceholderAsLabel = {
  meta: {
    type: "problem",
    docs: { description: "A field whose only name is its placeholder" },
    schema: [],
    messages: {
      only: "The placeholder is this field's only name; it disappears on typing and many screen readers skip it. Give it a label (the `label` prop of ui/Input, ui/Select, ui/Textarea, or a <label htmlFor>).",
    },
  },
  create(context) {
    // Collected from the AST (not the file text, so a comment or string that
    // says htmlFor does not count), and reported at the end of the file,
    // because a <label htmlFor> may come after its field.
    const literalTargets = new Set();
    let dynamicTarget = false;
    const pending = [];
    return {
      JSXAttribute(node) {
        if (!node.name || node.name.name !== "htmlFor") return;
        const v = literal(node);
        if (v) literalTargets.add(v);
        else dynamicTarget = true;
      },
      JSXOpeningElement(node) {
        const tag = tagName(node);
        if (!FIELD_TAGS.has(tag) || !attr(node, "placeholder")) return;
        if (tag === "input" && ["hidden", "submit", "button", "checkbox", "radio"].includes(literal(attr(node, "type")))) return;
        if (LABEL_PROPS.some((p) => attr(node, p))) return;
        if (node.attributes.some((a) => a.type === "JSXSpreadAttribute")) return; // props may carry the label
        if (insideLabel(node.parent)) return;
        pending.push(node);
      },
      "Program:exit"() {
        for (const node of pending) {
          const idAttr = attr(node, "id");
          const id = literal(idAttr);
          if (id && literalTargets.has(id)) continue;
          // id={x} next to htmlFor={x}: cannot be matched statically, so not reported.
          if (idAttr && !id && dynamicTarget) continue;
          context.report({ node, messageId: "only" });
        }
      },
    };
  },
};

const noReadonlyOrDisabledInputs = {
  meta: {
    type: "suggestion",
    docs: { description: "A field that is read-only, or disabled by design" },
    schema: [],
    messages: {
      off: "A {{what}} field cannot be reached or explained: a keyboard user may never land on it, and nothing says why it is off. Show the value as text, or say next to the field why it cannot be changed. Disabled while saving (`disabled={saving}`) is fine and not reported.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (!FIELD_TAGS.has(tagName(node))) return;
        const ro = attr(node, "readOnly");
        if (ro && (ro.value === null || literal(ro) !== "false")) {
          context.report({ node, messageId: "off", data: { what: "read-only" } });
          return;
        }
        if (alwaysTrue(attr(node, "disabled"))) context.report({ node, messageId: "off", data: { what: "permanently disabled" } });
      },
    };
  },
};

// Refs MEH-4467: the current business name stood in a bordered box above the
// real field and read as a second field (Sapir 30/12/2026). A box drawn like a
// field, holding one stored value (`{profile?.name}`) and nothing else. A chip
// is a <span>, a message is `{error}` or `{t(…)}`: neither is a stored value.
const VALUE_TAGS = new Set(["p", "div", "bdi", "output", "dd"]);
const BOXED = [/(?:^|[\s"'`])border(?=[\s"'`]|$)/, /(?:^|[\s"'`])rounded-(?:sm|md)(?=[\s"'`]|$)/, /(?:^|[\s"'`])px-[234](?=[\s"'`]|$)/];
const onlyChild = (el) => {
  const kids = el.children.filter((c) => !(c.type === "JSXText" && !c.value.trim()));
  if (kids.length !== 1) return null;
  return kids[0].type === "JSXElement" ? onlyChild(kids[0]) : kids[0];
};
const isStoredValue = (child) => {
  if (child?.type !== "JSXExpressionContainer") return false;
  const e = child.expression.type === "ChainExpression" ? child.expression.expression : child.expression;
  return e.type === "MemberExpression";
};
const noValueInFieldBox = {
  meta: {
    type: "suggestion",
    docs: { description: "A stored value in a box that looks like a field" },
    schema: [],
    messages: {
      box: "A value in a bordered box reads as a field that can be typed in. Show it as plain text, with «שינוי» on its line when it can be changed (docs/DESIGN.md, «A value changed elsewhere»).",
    },
  },
  create(context) {
    return {
      JSXElement(node) {
        const cls = VALUE_TAGS.has(tagName(node.openingElement)) && attr(node.openingElement, "className");
        if (!cls || !isStoredValue(onlyChild(node))) return;
        const text = context.sourceCode.getText(cls.value);
        if (BOXED.every((re) => re.test(text))) context.report({ node, messageId: "box" });
      },
    };
  },
};

const HEADINGS = new Set(["h1", "h2", "h3"]);

// MEH-3955: a native time field shows AM/PM on a phone set to English, and no
// attribute can make it 24-hour. Counts <input> and ui/Input alike, since
// ui/Input passes `type` straight through.
const CLOCK_TYPES = new Set(["time", "datetime-local"]);
// A native date field shows the phone's own format (MM/DD/YYYY on an English
// phone) and its own picker, different on every browser. ui/DateField is the
// one owner. ui/Input passes `type` through, so both tags count.
const isDateField = (node) => ["input", "Input"].includes(tagName(node) || "") && (literal(attr(node, "type")) || "").toLowerCase() === "date";
const isClockField = (node) => ["input", "Input"].includes(tagName(node) || "") && CLOCK_TYPES.has((literal(attr(node, "type")) || "").toLowerCase());

// MEH-4474: a colour passed through `style` skips every class-based guard
// (raw-color-tokens.sh reads literals, not expressions). The 08/12 sweep found
// the dashboard holiday card tinted from data this way (`h.color + "15"`), in
// a blue no token has. A colour in `style` must be a CSS variable
// (`var(--…)`, `rgb(var(--…))`), `transparent`, `currentColor` or `inherit`; anything else
// is reported, literal or expression. `COLOR.*` is the one JS exception: it is
// the token file itself (lib/color-tokens.js names inline `style` as its use).
const COLOR_PROPS = new Set([
  "color", "background", "backgroundColor", "borderColor", "borderTopColor",
  "borderBottomColor", "borderInlineStartColor", "borderInlineEndColor",
  "outlineColor", "fill", "stroke", "caretColor", "accentColor", "textDecorationColor",
]);
// `rgb(var(--color-x) / 0.5)` is how the theme variables are read (theme-colors.js
// keeps RGB triplets), so it counts as a token too.
const SAFE_COLOR = /^(var\(--[\w-]+\)|rgb\(var\(--[\w-]+\)( ?\/ ?[\d.]+%?)?\)|transparent|currentColor|inherit|initial|unset|none|url\(#[\w-]+\))$/i;

/** The values an expression can end up as: both sides of `? :`, `||`, `??`, the right side of `&&`. */
function branches(v) {
  if (v.type === "ConditionalExpression") return [...branches(v.consequent), ...branches(v.alternate)];
  if (v.type === "LogicalExpression") return [...(v.operator === "&&" ? [] : branches(v.left)), ...branches(v.right)];
  return [v];
}

const isSafeColor = (v) => {
  if (v.type === "Identifier") return v.name === "undefined";
  if (v.type === "MemberExpression") return v.object.type === "Identifier" && v.object.name === "COLOR";
  if (v.type === "Literal") return v.value === null || (typeof v.value === "string" && SAFE_COLOR.test(v.value.trim()));
  if (v.type !== "TemplateLiteral") return false;
  const start = v.quasis[0].value.cooked.trim();
  // `var(--token, ${fallback})` reads the token; the fallback is for a page without it.
  return v.expressions.length === 0 ? SAFE_COLOR.test(start) : /^var\(--[\w-]+, ?$/.test(start);
};

const noRawColorStyle = {
  meta: {
    type: "suggestion",
    docs: { description: "A colour set through the style prop" },
    schema: [],
    messages: {
      raw: "`{{prop}}` in `style` is not a design token, so no colour guard and no dark mode can see it. Use a token class (bg-primary, text-text, bg-warning-100 …), or a CSS variable (`var(--…)`) when the value is truly dynamic.",
    },
  },
  create(context) {
    return {
      JSXAttribute(node) {
        if (!node.name || node.name.name !== "style" || !node.value || node.value.type !== "JSXExpressionContainer") return;
        const objects = branches(node.value.expression).filter((v) => v.type === "ObjectExpression");
        for (const p of objects.flatMap((o) => o.properties)) {
          if (p.type !== "Property" || p.computed) continue;
          const key = p.key.type === "Identifier" ? p.key.name : p.key.type === "Literal" ? String(p.key.value) : null;
          if (!key || !COLOR_PROPS.has(key)) continue;
          if (branches(p.value).every(isSafeColor)) continue;
          context.report({ node: p, messageId: "raw", data: { prop: key } });
        }
      },
    };
  },
};

// A step number drawn by hand: a round element whose only content is a counter
// (`{i + 1}`, `{n}`). Not seen: a circle that prints its `children`, or a typed
// digit (the map legend shows sample markers that way).
const COUNTERS = new Set(["n", "step", "stepNumber", "numeral"]);
/** @returns {boolean} the node prints 1, 2, 3 and nothing else */
function isCounter(node) {
  if (node.type !== "JSXExpressionContainer") return false;
  const e = node.expression;
  if (e.type === "Identifier") return COUNTERS.has(e.name);
  return e.type === "BinaryExpression" && e.operator === "+" && e.right.type === "Literal" && e.right.value === 1;
}
const noHtmlStepNumber = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      hand: "A step number in a hand-made circle. Use ui/StepNumber (plain sentences in a numbered list: offer-detail/HowSteps).",
    },
  },
  create(context) {
    return {
      JSXElement(node) {
        const cls = attr(node.openingElement, "className");
        if (!cls || !/\brounded-full\b/.test(context.sourceCode.getText(cls))) return;
        const inside = node.children.filter((c) => !(c.type === "JSXText" && !c.value.trim()));
        if (inside.length === 1 && isCounter(inside[0])) context.report({ node, messageId: "hand" });
      },
    };
  },
};

// MEH-4480: a dashboard page builds its shell from ui/DashboardPage (one of
// five templates), not from PageHeader plus a hand-picked width. Codemod:
// scripts/codemods/dashboard-page.mjs. Checked: page files and the page-sized
// `*Client.jsx` files under app/[locale]/producer/dashboard/; a component in
// components/ may still use PageHeader (DashboardPage itself does).
const DASHBOARD_PAGE = /app\/\[locale\]\/producer\/dashboard\/(?:.*\/)?(?:page|\w*Client)\.jsx?$/;
const PAGE_HEADER = /(?:^|\/)components\/ui\/PageHeader(?:\.jsx)?$/;
const dashboardPageTemplate = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      template:
        "A dashboard page builds its shell from ui/DashboardPage (template list | form | settings | day | overview), not from PageHeader and its own width. Run scripts/codemods/dashboard-page.mjs <template> <file>.",
    },
  },
  create(context) {
    const file = (context.filename ?? context.getFilename()).replace(/\\/g, "/");
    if (!DASHBOARD_PAGE.test(file)) return {};
    return {
      ImportDeclaration(node) {
        if (PAGE_HEADER.test(node.source.value)) context.report({ node, messageId: "template" });
      },
    };
  },
};

// A message in a tinted box, drawn by hand. Sapir 30/12: two notices of the
// joining form had their words in different colours, each written on its own.
const BOX_GROUND = /(?:^|[\s"'`])bg-(?:(?:green|warning|danger|success)-(?:50|100)|(?:primary|accent|error)\/\d+)(?=[\s"'`])/;
const noHtmlNoticeBox = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      hand: "A tinted message box made by hand. Use ui/Notice (tone info or warning) for a fact about the screen, ui/InlineMessage variant=\"box\" for what failed or succeeded.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const cls = ["div", "p", "section", "aside"].includes(tagName(node) || "") && attr(node, "className");
        if (!cls) return;
        const text = context.sourceCode.getText(cls);
        if (BOX_GROUND.test(text) && /\brounded-(?:sm|md|lg)\b/.test(text) && /(?:^|[\s"'`])p[xy]?-\d/.test(text)) {
          context.report({ node, messageId: "hand" });
        }
      },
    };
  },
};

// A state in a coloured pill, drawn by hand: a <span> that is a small round (or
// md) label with a status colour, or with a colour picked from a list by status.
// The colour list is recognised by name (STATUS_…, TONE_…, or a cls / colour /
// tone variable). Not seen: a list under another name, or a small-text class that
// sits on the parent of a pill with a fixed colour.
const PILL_SHAPE = /\brounded-(?:full|md)\b/;
const PILL_COLOR = /\bbg-(?:warning|danger|success)-\d+\b|\bbg-green-(?:50|100) text-/;
const PILL_COLOR_LIST = /\b(?:STATUS|TONE)_[A-Z_]+\b|\$\{\s*(?:\w*(?:[cC]ls|[cC]olou?r|[tT]one)\w*)\b/;
const noHtmlStatusPill = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      hand: "A state in a hand-made coloured pill. Use ui/StatePill with a tone (success, warning, error, info, neutral).",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const cls = tagName(node) === "span" && attr(node, "className");
        if (!cls) return;
        const text = context.sourceCode.getText(cls);
        if (!PILL_SHAPE.test(text) || !/\bpx-/.test(text)) return;
        if (PILL_COLOR_LIST.test(text) || (/\btext-(?:2?xs|compact)\b/.test(text) && PILL_COLOR.test(text))) {
          context.report({ node, messageId: "hand" });
        }
      },
    };
  },
};

// A coloured line down one side of a box: the first mark of a generated screen
// (docs/DESIGN.md «Do's and Don'ts»). Checked: a side border of 2px or more, on
// any element, in one class string. Left alone: the neutral `border-border` line
// that ties fields to the choice above them, and a <blockquote>. Not seen: a
// class kept in a constant, and a narrow coloured element laid along the edge.
const SIDE_LINE = /(?:^|[\s"'`:])border-[selr]-(?:[248]|\[[^\]]*\])(?=[\s"'`]|$)/;
const NEUTRAL_LINE = /(?:^|[\s"'`:])border-(?:[selr]-)?border(?=[\s"'`]|$)/;
const noSideStripe = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      stripe: "A coloured line down the side of a box. Say it in words, or use ui/InlineMessage (a message), ui/StatePill (a state) or a <blockquote> (a quote). A neutral line that ties fields together is border-border.",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const cls = tagName(node) !== "blockquote" && attr(node, "className");
        if (!cls) return;
        const text = context.sourceCode.getText(cls);
        if (SIDE_LINE.test(text) && !NEUTRAL_LINE.test(text)) context.report({ node, messageId: "stripe" });
      },
    };
  },
};

// A label in a bubble drawn by hand («המוצר המוביל», «שוק» above a title): each
// one got a tint of its own, so the site had three looks for one thing. The one
// look is ui/Badge, `soft` or `press` for a link (Sapir 30/12,
// docs/DESIGN.md «Do's and Don'ts»).
// Counted: a small round label with a light tint of a brand colour on a <span>,
// <p>, <div> or <li>; and on any element, a link too, that stands right above a
// title. Also the site's thin line around a small round label nobody can press: a line
// says «press me», as on every chip and button here (Sapir 30/12; Carbon draws it
// on clickable tags only). Left alone: what `no-html-status-pill` counts, a
// filter or a button. Not seen: classes kept in a constant, and a pill drawn by
// a component of its own above the title.
const LABEL_TAGS = new Set(["span", "p", "div", "li"]);
const BRAND_TINT = /(?:^|[\s"'`])bg-(?:(?:primary|accent|gold[\w-]*)\/\d+|green-(?:50|100))(?=[\s"'`]|$)/;
const DRAWN_LINE = /(?:^|[\s"'`])border-border(?=[\s"'`]|$)/;
const PILL_FILL = /(?:^|[\s"'`])bg-\S+/;
const SMALL_TEXT = /\btext-(?:2?xs|compact)\b/;
const TITLE_TAGS = new Set([...HEADINGS, "PageTitle", "SectionHeading", "Heading"]);

/** The JSX element right after this one among its siblings, or null. */
function nextElement(element) {
  const siblings = element.parent?.children ?? [];
  return siblings.slice(siblings.indexOf(element) + 1).find((n) => n.type === "JSXElement") ?? null;
}

const noLabelPill = {
  meta: {
    type: "suggestion",
    schema: [],
    messages: {
      pill: "A label in a hand-made bubble. Use ui/Badge variant=\"soft\" (public/LeadMark under a product's name) or, when it is a link, public/KindLine; a state that changes is ui/StatePill.",
      line: "A line around a label nobody can press makes it look like a button. Drop the frame (an icon and a word), or use ui/Badge variant=\"soft\".",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        const cls = attr(node, "className");
        if (!cls) return;
        const text = context.sourceCode.getText(cls);
        if (!/\brounded-full\b/.test(text) || !/\bpx-/.test(text) || !SMALL_TEXT.test(text)) return;
        const next = nextElement(node.parent);
        const aboveTitle = PILL_FILL.test(text) && next && TITLE_TAGS.has(tagName(next.openingElement));
        const label = LABEL_TAGS.has(tagName(node)) && BRAND_TINT.test(text) && !(tagName(node) === "span" && PILL_COLOR.test(text));
        if (aboveTitle || label) context.report({ node, messageId: "pill" });
        else if (LABEL_TAGS.has(tagName(node)) && DRAWN_LINE.test(text) && !attr(node, "onClick")) context.report({ node, messageId: "line" });
      },
    };
  },
};

// 1/1/2027: every look-alike so far was found by eye, and then got a check of its
// own (tiles, back links, photo picker). The day buttons of the order window
// passed all of them: a new mix of classes is a copy of nothing. So the rule is
// on the act: outside components/ui/ a thing people press does not draw its own
// ground, frame or shadow. Corners alone are fine (the focus ring follows them),
// and so are a divider on one side and a hover ground.
// Not seen: classes that come from a prop, an import, a function call or a
// reassigned variable, `<motion.button>`, and a box drawn on a <span> inside.
const PRESSED = new Set(["Pressable", "Button", "button", "IconButton", "Link", "a", "ExternalLink", "label"]);
// What a control shows only for a moment is not its look.
const MOMENT = /^(group-|peer-)?(hover|focus|focus-visible|focus-within|active|disabled)(\/\w+)?$|^(print|forced-colors|motion-\w+)$/;
const GROUND = /^(quiet-fill|shadow(-(?!none$).+)?|ring(-\d+)?|bg-(?!transparent$|none$|inherit$|current$|clip-|cover$|contain$|center$|top$|bottom$|left$|right$|no-repeat$).+)$/;
const ALL_SIDES = /^border(-([1-9]|\[[\d.]+px\]))?$/;

/** A ground, a shadow or a line on all sides; a line on one side is a divider. */
function drawsBox(text) {
  const classes = text
    .split(/\s+/)
    .map((c) => c.split(/:(?![^[]*\])/))
    .filter((parts) => !parts.slice(0, -1).some((v) => MOMENT.test(v)))
    .map((parts) => parts.at(-1).replace(/^!/, ""));
  if (classes.some((c) => GROUND.test(c))) return true;
  const framed = classes.some((c) => ALL_SIDES.test(c)) || (classes.includes("border-x") && classes.includes("border-y"));
  return framed && !(classes.includes("border-transparent") && !classes.some((c) => /^border-[a-z]{3,}/.test(c) && c !== "border-transparent"));
}

/** Every piece of text a className can hold: both arms of a condition, and a const of the same file. */
function classText(node, scope, seen = new Set()) {
  if (!node || seen.has(node)) return "";
  seen.add(node);
  const of = (n) => classText(n, scope, seen);
  switch (node.type) {
    case "Literal": return typeof node.value === "string" ? node.value : "";
    case "JSXExpressionContainer": return of(node.expression);
    case "TemplateLiteral": return [...node.quasis.map((q) => q.value.cooked), ...node.expressions.map(of)].join(" ");
    case "ConditionalExpression": return `${of(node.consequent)} ${of(node.alternate)}`;
    case "LogicalExpression": return `${of(node.left)} ${of(node.right)}`;
    case "BinaryExpression": return node.operator === "+" ? `${of(node.left)} ${of(node.right)}` : "";
    case "ObjectExpression": return node.properties.map((p) => of(p.value)).join(" ");
    // LOOK.on, LOOK[state]: any of the looks the table holds
    case "MemberExpression": return of(node.object);
    case "Identifier": {
      for (let s = scope; s; s = s.upper) {
        const found = s.set.get(node.name);
        if (found) return of(found.defs[0]?.node?.init);
      }
      return "";
    }
    default: return "";
  }
}

const noHandLook = {
  meta: {
    type: "suggestion",
    docs: { description: "A button or link that a screen draws by itself (ground, frame or shadow)" },
    schema: [],
    messages: {
      hand: "A screen does not draw its own button. Use ui/Button, ActionButton, PillChoice or ToggleChips, or buttonLook()/cardSurface(); a look that is missing is added in components/ui/ (docs/DESIGN.md «A screen does not draw a button»).",
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (!PRESSED.has(tagName(node))) return;
        const text = classText(attr(node, "className")?.value, context.sourceCode.getScope(node));
        if (drawsBox(text)) context.report({ node, messageId: "hand" });
      },
    };
  },
};

const plugin = {
  meta: { name: "design-system" },
  rules: {
    "no-hand-price": noHandPrice,
    "no-html-card": noHtmlCard,
    "no-hand-look": noHandLook,
    "no-html-button": elementRule("A hand-written <button>", "ui/Button (IconButton for an icon-only control)", (n) => tagName(n) === "button"),
    "no-html-details": elementRule("A hand-written <details>", "FaqRow for a question and its answer, ui/DisclosureRow for any other row that opens", (n) => tagName(n) === "details"),
    "no-html-select": elementRule("A hand-written <select>", "ui/Select", (n) => tagName(n) === "select"),
    "no-html-textarea": elementRule("A hand-written <textarea>", "ui/Textarea", (n) => tagName(n) === "textarea"),
    "no-html-checkbox": elementRule("A hand-written checkbox <input>", "ui/Checkbox (ui/Switch for an on/off setting)", inputOfType(new Set(["checkbox"]))),
    "no-html-radio": elementRule("A hand-written radio <input>", "a shared radio group (none yet, MEH-3826) — keep the count from growing", inputOfType(new Set(["radio"]))),
    "no-html-file": elementRule("A hand-written file <input>", "components/PhotoField (PhotoPickButton for the button alone); a customer's row of photos: ReviewPhotoPicker. A file the AI reads, a drop zone and the account photo keep their own, counted in the ratchet", inputOfType(new Set(["file"]))),
    "no-html-heading": elementRule("A hand-written <h1>–<h3>", "ui/PageTitle for the page's h1 (ui/PageHeader on a dashboard page), ui/SectionHeading for a section", (n) => HEADINGS.has(tagName(n))),
    "no-html-anchor": elementRule("A hand-written <a>", "ui/Link for a page of ours, ui/ExternalLink for another site, mailto: or tel: (codemod: scripts/codemods/external-link.mjs)", (n) => tagName(n) === "a"),
    "no-html-time": elementRule("A native time field (type=\"time\" or \"datetime-local\"), which shows AM/PM on an English phone", "ui/TimeOfDaySelect, or ui/DateTimeField for a date and a time", isClockField),
    "no-html-date": elementRule("A native date field (type=\"date\"), which shows the phone's own date format and picker", "ui/DateField (ui/DateTimeField for a date and a time)", isDateField),
    "no-html-table": elementRule("A hand-written <table>", "ui/DataTable: pass the column names and a <tbody>", (n) => tagName(n) === "table"),
    "no-placeholder-as-label": noPlaceholderAsLabel,
    "no-readonly-or-disabled-inputs": noReadonlyOrDisabledInputs,
    "no-value-in-field-box": noValueInFieldBox,
    "no-raw-color-style": noRawColorStyle,
    "no-html-step-number": noHtmlStepNumber,
    "dashboard-page-template": dashboardPageTemplate,
    "no-html-status-pill": noHtmlStatusPill,
    "no-html-notice-box": noHtmlNoticeBox,
    "no-side-stripe": noSideStripe,
    "no-label-pill": noLabelPill,
  },
};

export default plugin;
