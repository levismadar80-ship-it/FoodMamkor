/**
 * Module:   e2e-sticky (local ESLint plugin, run only on frontend/e2e)
 * Purpose:  `visible-before-click` — a click on a sticky or fixed control is
 *           preceded, in the same block, by a statement that is exactly
 *           `await expect(x).toBeInViewport(…)` (or the house
 *           `await expectSeen(x)` of e2e/flows/_seen.ts), where `x` is the
 *           click's own locator
 *           (`btn` also covers `btn.first()/.nth()/.last()`, never a child of
 *           `btn`), with no scroll in any statement between the two.
 *           Not a wait (PR #6794 review): `toBeVisible()` (attached and
 *           visible, not "intersects the viewport", so a visible sticky
 *           control scrolled out of view passes it and the click still
 *           auto-scrolls; playwright.dev/docs/api/class-locatorassertions);
 *           `expect.soft(…)` (a failed soft assertion lets the test run on
 *           into the click; playwright.dev/docs/test-assertions#soft-assertions);
 *           an unawaited assertion; one inside a
 *           callback, `.then`, `if` or any nested function; one bundled with
 *           more work in its statement (`.then(scroll)`, `Promise.all`); one on
 *           a parent locator.
 *
 *           Why (PR #6576, 18/12, spec 58 ~line 968): a test scrolled, then
 *           clicked the sticky header's location button before it had
 *           appeared. Playwright's click retries by scrolling the target into
 *           view; for a `position: sticky` element that scrolls the page to
 *           the element's place in the flow (the top), the list jumps, and
 *           the click timed out (1-3 runs in 80). The web-first assertion
 *           waits for the control to intersect the viewport where the test
 *           left the page, so the click needs no scroll. This is partial
 *           evidence, not a proof that nothing scrolls: the hit-target check
 *           and layout shifts after the assertion are not seen.
 *           A control that is legitimately below the fold at click time gets
 *           a deliberate `scrollIntoViewIfNeeded()` before the click instead
 *           (the rule only reports a click, so that is outside its scope).
 *
 *           A deliberate case: `// eslint-disable-next-line
 *           e2e-sticky/visible-before-click -- <reason>` (the ratchet counts a
 *           disable with no reason).
 *
 *           `no-bare-wheel` — a spec scrolls the page with `scrollPage(page, dy)`
 *           (e2e/flows/_scroll-page.ts), not `mouse.wheel`: on the nightly
 *           iPhone project Playwright throws «Mouse wheel is not supported in
 *           mobile WebKit» (MEH-4781). A test that runs in Chromium only, or
 *           is about the wheel itself, says so in a disable with a reason.
 *
 * Does NOT: know which elements are sticky by itself. STICKY_TESTIDS is a
 *           hand list, found 18/12 by grepping frontend/components and
 *           frontend/app for `sticky` / `fixed` elements that carry a
 *           data-testid (header, bottom nav, sticky bars, filter bars). A new
 *           sticky control is caught only once its testid is added here.
 *           Blind spots, by construction:
 *           - a locator not built from a data-testid (getByRole("button",
 *             { name }) inside the header) or from a testid in a variable;
 *           - a locator passed into a helper and clicked there, or clicked
 *             through `clickInView` / `dispatchEvent("click")`;
 *           - an assertion in an enclosing or earlier block (a `test.step`
 *             body is its own block), or on another spelling of the same
 *             locator (`expect(page.getByTestId("x"))` then `btn.click()`);
 *           - a scroll hidden in a helper between the assertion and the
 *             click (only `mouse.wheel`, `scroll/scrollTo/scrollBy(`,
 *             `scrollIntoView*`, `scrollTop/Left =`, also inside
 *             `page.evaluate`, and End/PageDown/Home/PageUp/Space key presses,
 *             with or without Control/Meta/Shift/Alt, are seen).
 * Related:  scripts/checks/e2e-playwright-lint-ratchet.mjs (gates it, with
 *           a control snippet); e2e/playwright-recommended.eslint.config.mjs.
 * History:  MEH-3880 (creation, 18/12; narrowed to awaited same-locator
 *           statements after the PR #6794 review, 18/12; toBeInViewport or
 *           expectSeen only, hard assertions only, after the second review).
 */

/** data-testid values of sticky / fixed controls on pages that scroll. */
export const STICKY_TESTIDS = new Set([
  // Header pill — `sticky top-0` (components/Header.jsx, HeaderCartLink.jsx).
  "header-login-link",
  "header-search",
  "header-search-mobile",
  "header-cart-link",
  "header-logo-mark",
  "header-logo-lockup",
  // Header location control — lands with PR #6576 (Header.jsx there).
  "header-home-location",
  "header-discovery-location",
  // Bottom nav — `fixed bottom-0` (components/BottomNav.jsx).
  "bottom-nav",
  // Business page contact bar (producer/[id]/components/StickyContactBar.jsx).
  "sticky-contact-bar",
  "sticky-primary-cta",
  "sticky-site-order-cta",
  // /join sticky bar (components/join/JoinStickyBar.jsx).
  "join-sticky-bar",
  "join-sticky-cta",
  // Order bar (components/public/OrderBar.jsx).
  "order-bar",
  "order-bar-open",
  // Back to top (components/BackToTop.jsx).
  "back-to-top",
  // Registration bar (components/RegistrationOverlays.jsx).
  "registration-bar",
  "registration-bar-pill",
  // Section anchor nav (components/SectionAnchorNav.jsx).
  "section-anchor-nav",
  "section-nav-row",
  // /producers controls, sticky at every width (components/ProducersClient.jsx).
  "producers-sticky-controls",
  "producers-category-row",
  "producers-filter-bar",
  "producers-filter-row",
  "producers-filters-button",
  "personal-match-chip",
  // Home filter bar (app/[locale]/home/HomeProducersGrid.jsx).
  "home-filter-bar",
  "home-filter-row",
  "home-filters-button",
  "home-category-row",
  // /events, /experiences, /group-buys: sticky from md (components/DiscoveryBar.jsx).
  "events-filters-button",
  "events-bar-location",
  "group-buys-bar-location",
  "group-buys-desktop-status",
  // Pricing result bar (components/pricing/PricingResultBar.jsx).
  "pricing-bar",
]);

/** Testid prefixes of sticky controls with a dynamic suffix. */
export const STICKY_PREFIXES = ["section-nav-pill-"];

const CLICKS = new Set(["click", "tap", "dblclick"]);
const VISIBLE = new Set(["toBeInViewport"]);
const VISIBLE_HELPERS = new Set(["expectSeen"]);
const SCROLL_RE = /\bmouse\s*\.\s*wheel\b|\bscroll(?:To|By|Page|IntoView\w*)?\s*\(|\bscrollIntoView\w*\b|\bscroll(?:Top|Left)\s*[-+]?=(?!=)|\bpress\(\s*["'`](?:(?:Control|Meta|Shift|Alt)\+)*(?:End|PageDown|PageUp|Home|Space)\b/;

export function isStickyTestId(value, isPrefixOnly = false) {
  if (typeof value !== "string") return false;
  if (!isPrefixOnly && STICKY_TESTIDS.has(value)) return true;
  return STICKY_PREFIXES.some((prefix) => value.startsWith(prefix));
}

/** The sticky testid a string argument names, or null. */
function stickyFromArg(arg, method) {
  if (!arg) return null;
  let text = null;
  let prefixOnly = false;
  if (arg.type === "Literal" && typeof arg.value === "string") text = arg.value;
  else if (arg.type === "TemplateLiteral") {
    text = arg.quasis[0].value.cooked;
    prefixOnly = arg.expressions.length > 0;
  }
  if (text === null) return null;
  if (method === "getByTestId") return isStickyTestId(text, prefixOnly) ? text : null;
  // locator('[data-testid="x"]') / locator("data-testid=x")
  for (const m of text.matchAll(/data-testid\s*[=^]?=\s*["']?([\w-]+)/g)) {
    if (isStickyTestId(m[1], prefixOnly && m.index + m[0].length === text.length)) return m[1];
  }
  return null;
}

const SKIP = new Set(["parent", "loc", "range", "tokens", "comments"]);
const FUNCTIONS = new Set(["ArrowFunctionExpression", "FunctionExpression", "FunctionDeclaration"]);

function findVariable(scope, name) {
  for (let s = scope; s; s = s.upper) {
    const v = s.set.get(name);
    if (v) return v;
  }
  return null;
}

/** The sticky testid an expression's locator is built from, following `const` bindings. */
function stickyIn(node, scope, depth = 0) {
  if (!node || typeof node !== "object" || depth > 6) return null;
  if (FUNCTIONS.has(node.type)) return null;
  if (node.type === "Identifier") {
    const v = findVariable(scope, node.name);
    const def = v && v.defs[0];
    if (def && def.node.type === "VariableDeclarator" && def.node.init) return stickyIn(def.node.init, scope, depth + 1);
    return null;
  }
  if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && !node.callee.computed) {
    const method = node.callee.property.name;
    if (method === "getByTestId" || method === "locator") {
      const hit = stickyFromArg(node.arguments[0], method);
      if (hit) return hit;
    }
  }
  for (const key of Object.keys(node)) {
    if (SKIP.has(key)) continue;
    const v = node[key];
    const kids = Array.isArray(v) ? v : [v];
    for (const kid of kids) {
      if (kid && typeof kid.type === "string") {
        const hit = stickyIn(kid, scope, depth);
        if (hit) return hit;
      }
    }
  }
  return null;
}

/** Calls that narrow a locator to one of its own matches, never to a descendant. */
const NARROW = new Set(["first", "last", "nth"]);

/**
 * `btn` for `btn.first()` / `btn.nth(0).last()`: the identifier a target is
 * built from by positional narrowing only. `bar.getByTestId("x")` or
 * `nav.locator("a").first()` return null: a visible parent says nothing about
 * a child control (PR #6794 review, case d).
 */
function narrowedRoot(node) {
  let n = node;
  while (n.type === "CallExpression" && n.callee.type === "MemberExpression" && !n.callee.computed && NARROW.has(n.callee.property.name)) {
    n = n.callee.object;
  }
  return n.type === "Identifier" && n !== node ? n.name : null;
}

const norm = (s) => s.replace(/\s+/g, "");

function isExpectCall(node) {
  if (!node || node.type !== "CallExpression") return false;
  const fn = node.callee;
  // Only the hard `expect(...)`: `expect.soft(...)` fails and carries on into the click.
  return fn.type === "Identifier" && fn.name === "expect";
}

/**
 * True only for a statement that is, by itself, `await expect(<target>).toBeInViewport(…)`
 * (or the house `await expectSeen(<target>, …)`). `toBeVisible` and `expect.soft` do not count.
 * Not counted (PR #6794 review): an unawaited assertion (a); one inside a
 * callback, `.then`, `if` or any nested function, which may run late or never
 * (b); one chained or bundled with more work in the same statement, such as
 * `.then(() => scroll)` or `Promise.all([…, scroll])` (c); one on another
 * locator, a parent included (d).
 */
function isAwaitedVisibleWait(stmt, targets, sourceCode) {
  if (!stmt || stmt.type !== "ExpressionStatement" || stmt.expression.type !== "AwaitExpression") return false;
  const call = stmt.expression.argument;
  if (!call || call.type !== "CallExpression") return false;
  const callee = call.callee;
  if (callee.type === "MemberExpression" && !callee.computed && VISIBLE.has(callee.property.name) && isExpectCall(callee.object)) {
    const subject = callee.object.arguments[0];
    return Boolean(subject) && targets.has(norm(sourceCode.getText(subject)));
  }
  // The house helper e2e/flows/_seen.ts polls "in the viewport, not covered": a stronger wait.
  if (callee.type === "Identifier" && VISIBLE_HELPERS.has(callee.name) && call.arguments[0]) {
    return targets.has(norm(sourceCode.getText(call.arguments[0])));
  }
  return false;
}

const visibleBeforeClick = {
  meta: {
    type: "problem",
    docs: { description: "A click on a sticky/fixed control waits for it with a hard toBeInViewport assertion (or expectSeen) first (MEH-3880)." },
    messages: {
      missing:
        "Click on the sticky/fixed control \"{{id}}\" with no hard `await expect({{target}}).toBeInViewport()` (or `await expectSeen({{target}})`) before it in this block{{why}}. " +
        "Playwright's click retry scrolls a sticky element into view and the page jumps to the top (PR #6576). " +
        "`toBeVisible()` is not enough: it passes for an attached element outside the viewport (https://playwright.dev/docs/api/class-locatorassertions), " +
        "and `expect.soft()` lets the test continue into the click after a failure (https://playwright.dev/docs/test-assertions#soft-assertions). " +
        "Wait for it first, or `// eslint-disable-next-line e2e-sticky/visible-before-click -- <reason>`.",
    },
    schema: [],
  },
  create(context) {
    const sourceCode = context.sourceCode;
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression" || callee.computed || !CLICKS.has(callee.property.name)) return;
        const target = callee.object;
        const scope = sourceCode.getScope(node);
        const id = stickyIn(target, scope);
        if (!id) return;

        const targets = new Set([norm(sourceCode.getText(target))]);
        // `expect(btn)` also covers `btn.first().click()`: positional narrowing of the same locator only.
        const root = narrowedRoot(target);
        const rootIsLocator = root && stickyIn({ type: "Identifier", name: root }, scope);
        if (rootIsLocator) targets.add(root);

        // The statement that holds the click, as a member of a statement list.
        let stmt = node;
        while (stmt.parent && !Array.isArray(stmt.parent.body) && stmt.parent.type !== "SwitchCase") {
          if (FUNCTIONS.has(stmt.parent.type)) break;
          stmt = stmt.parent;
        }
        const list = stmt.parent && (Array.isArray(stmt.parent.body) ? stmt.parent.body : stmt.parent.consequent);
        let why = "";
        if (Array.isArray(list)) {
          for (let i = list.indexOf(stmt) - 1; i >= 0; i -= 1) {
            if (isAwaitedVisibleWait(list[i], targets, sourceCode)) return;
            if (SCROLL_RE.test(sourceCode.getText(list[i]))) {
              why = " after the last scroll";
              break;
            }
          }
        }
        context.report({ node, messageId: "missing", data: { id, target: rootIsLocator ? root : sourceCode.getText(target), why } });
      },
    };
  },
};

const noBareWheel = {
  meta: {
    type: "problem",
    docs: { description: "Specs scroll with scrollPage(), which also works in mobile WebKit, not mouse.wheel (MEH-4781)." },
    messages: {
      wheel:
        "`mouse.wheel` throws in mobile WebKit, so this test fails on the nightly iPhone run. Use `await scrollPage(page, dy)` from e2e/flows/_scroll-page.ts, " +
        "or, for a Chromium-only test, `// eslint-disable-next-line e2e-sticky/no-bare-wheel -- <reason>`.",
    },
    schema: [],
  },
  create(context) {
    return {
      'CallExpression[callee.property.name="wheel"][callee.object.property.name="mouse"]'(node) {
        context.report({ node, messageId: "wheel" });
      },
    };
  },
};

export default {
  meta: { name: "e2e-sticky" },
  rules: { "visible-before-click": visibleBeforeClick, "no-bare-wheel": noBareWheel },
};
