// Module:   _responsive-checks
// Purpose:  Compare one page across widths (390, 768, 1024, 1280), which a
//           check of one screen at a time cannot do (Sapir 15/12, after the
//           desktop discovery bars stood in two rows unlike the phone and
//           nothing caught it, PR #6632):
//           (1) a control inventory: the label of every button, link, tab,
//               radio, checkbox, chip and [aria-pressed] control in the header,
//               in main and in the opened «סינון» sheet (#filter-sheet-panel);
//               a label found at one width only, or on the phone and not on
//               desktop (or the reverse), or both on the row and in the sheet
//               at one width;
//           (2) the five responsive layout failure classes of ReDeCheck
//               (Walsh, McMinn, Kapfhammer, Sheffield, ISSTA 2017): collision,
//               viewport protrusion, a row that wraps at some widths only,
//               protrusion from the container, and a "small range" failure,
//               one that shows at exactly one width.
// Touches:  only the page it is given; opens and closes «סינון».
// Does NOT: judge which width is right. A label on the phone only can be on
//           purpose (Sapir 11/12: no desktop header links). It flags, the
//           reader decides, and a known case is said once in the checklist.
// Related:  scripts/qa/discovery-sweep.mjs (caller), scripts/qa/
//           responsive-checks.test.mjs (self-test on fixtures),
//           frontend/e2e/flows/76-discovery-bar-parity.spec.ts (PR #6632: the
//           six discovery pages per PR; this is the whole-site net).
// History:  MEH-4467 (15/12/2026).

export const WIDTHS = [
  ["390", { width: 390, height: 844 }, true],
  ["768", { width: 768, height: 1024 }, true],
  ["1024", { width: 1024, height: 768 }, false],
  ["1280", { width: 1280, height: 800 }, false],
];

const CONTROL_SEL = [
  "button",
  "a[href]",
  "[role=button]",
  "[role=tab]",
  "[role=radio]",
  "[role=checkbox]",
  "[role=switch]",
  "[role=option]",
  "[aria-pressed]",
  "input[type=checkbox]",
  "input[type=radio]",
  "[data-testid^=chip-]",
].join(",");

/**
 * Normalise a control's label so the same control matches across widths: a
 * count or a number («סינון (2)», «24 בתי עסק») is dropped, spaces collapsed.
 */
export function normLabel(s) {
  return String(s || "")
    .replace(/[\d₪%()·•|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** In the page: labels of the visible controls under `root` (a selector or an element). */
function labelsIn({ rootSel, controlSel }) {
  const roots = [...document.querySelectorAll(rootSel)];
  const seen = new Set();
  for (const root of roots) {
    for (const el of root.querySelectorAll(controlSel)) {
      if (!el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) continue;
      if (el.closest("[aria-hidden=true],[inert]")) continue;
      // A card's own link carries the whole card text: a list, not a control.
      if (el.closest("article,[data-testid$=-card],[data-testid*=-card-]")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      let label = el.getAttribute("aria-label") || "";
      if (!label && el.labels?.length) label = el.labels[0].innerText;
      if (!label) label = el.innerText || el.getAttribute("title") || "";
      label = label.replace(/\s+/g, " ").trim();
      if (label && label.length <= 40) seen.add(label);
    }
  }
  return [...seen];
}

/**
 * In the page: ReDeCheck's per-width failures. Each one has a signature that
 * names the same element at every width (nearest data-testid, tag, label),
 * so a failure can be compared across widths.
 */
function layoutFailures() {
  const W = document.documentElement.clientWidth;
  const out = [];
  const vis = (el) => {
    if (!el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) return false;
    if (el.closest("[aria-hidden=true],[inert]")) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 1 && r.height >= 1;
  };
  const sig = (el) => {
    const owner = el.closest("[data-testid]");
    const own = el.getAttribute("data-testid") || el.id || el.getAttribute("aria-label") || (el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 24);
    const where = owner && owner !== el ? owner.getAttribute("data-testid") + ">" : "";
    // React's useId (`_R_…`) differs per render: not part of a name.
    return `${where}${el.tagName.toLowerCase()}${own ? `«${own.replace(/_R_[\w#:-]*/g, "id").replace(/[\d₪]+/g, "#")}»` : ""}`;
  };
  const clips = (el) => {
    const cs = getComputedStyle(el);
    return /(auto|scroll|hidden|clip)/.test(cs.overflowX) || /(auto|scroll|hidden|clip)/.test(cs.overflow);
  };
  // Clipped or scrolled by an ancestor: a carousel, a scroller. Not a failure.
  const clippedBy = (el, stop) => {
    for (let p = el.parentElement; p && p !== stop && p !== document.body; p = p.parentElement) if (clips(p)) return true;
    return false;
  };
  const fixedish = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const pos = getComputedStyle(p).position;
      if (pos === "fixed" || pos === "sticky") return true;
    }
    return false;
  };
  const scope = document.querySelector("main") ? [document.querySelector("header"), document.querySelector("main")].filter(Boolean) : [document.body];
  const items = scope
    .flatMap((root) => [...root.querySelectorAll(`${"button,a[href],[role=button],[role=tab],input,select,textarea,img,h1,h2,h3,label,[data-testid^=chip-]"}`)])
    .filter(vis)
    .slice(0, 1500);

  // Viewport protrusion: an element past the edge that nothing clips.
  for (const el of items) {
    const r = el.getBoundingClientRect();
    if ((r.right > W + 1 || r.left < -1) && !clippedBy(el, null)) {
      out.push({ kind: "viewport", sig: sig(el), detail: `${Math.round(r.left)}–${Math.round(r.right)} of ${W}` });
    }
  }
  // Container protrusion: past the box (border or background) it sits in.
  for (const el of items) {
    const r = el.getBoundingClientRect();
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (clips(p)) break;
      const cs = getComputedStyle(p);
      const boxed = parseFloat(cs.borderTopWidth) > 0 || (cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent");
      if (!boxed) continue;
      const pr = p.getBoundingClientRect();
      const past = Math.max(pr.left - r.left, r.right - pr.right);
      if (past > 2) out.push({ kind: "container", sig: sig(el), detail: `${Math.round(past)}px past ${sig(p)}` });
      break;
    }
  }
  // Collision: two controls or headings that overlap, neither inside the
  // other, and the top one at the overlap is one of the two (not a layer
  // beneath). Sticky and fixed bars are discovery-states' (a). Measured on
  // each line box (getClientRects), so two inline links that wrap onto the
  // same lines do not count. A box that lies wholly inside the other is a
  // control placed on purpose over a larger one (a heart on a card link, an
  // eye in a password field), not a collision: ReDeCheck counts only
  // partial overlaps too.
  // The part of an element its clipping ancestors leave visible: a chip
  // scrolled out of a horizontal row is clipped there, and must not count
  // as overlapping whatever sits beyond the row (measured on the #6632
  // preview, /map at 1024: «חלב וביצים» scrolled past the row's edge was
  // reported over a map marker).
  const shown = (el) => {
    let r = el.getBoundingClientRect();
    let v = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (!clips(p)) continue;
      const c = p.getBoundingClientRect();
      v = { left: Math.max(v.left, c.left), right: Math.min(v.right, c.right), top: Math.max(v.top, c.top), bottom: Math.min(v.bottom, c.bottom) };
    }
    return v;
  };
  const within = (x, y, v) => x >= v.left && x <= v.right && y >= v.top && y <= v.bottom;
  const ctl = items.filter((el) => !/^img$/i.test(el.tagName) && !fixedish(el));
  const inside = (p, q) => p.left >= q.left - 1 && p.right <= q.right + 1 && p.top >= q.top - 1 && p.bottom <= q.bottom + 1;
  const rect = new Map(ctl.map((el) => [el, el.getBoundingClientRect()]));
  for (let i = 0; i < ctl.length; i++) {
    const a = ctl[i], ra = rect.get(a);
    for (let j = i + 1; j < ctl.length; j++) {
      const b = ctl[j];
      if (a.contains(b) || b.contains(a)) continue;
      const rb = rect.get(b);
      if (Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) <= 4 || Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) <= 4) continue;
      if (inside(ra, rb) || inside(rb, ra)) continue;
      let hit = null;
      for (const p of a.getClientRects()) for (const q of b.getClientRects()) {
        const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
        const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
        if (w > 4 && h > 4 && (!hit || w * h > hit.w * hit.h)) hit = { w, h, x: Math.max(p.left, q.left) + w / 2, y: Math.max(p.top, q.top) + h / 2 };
      }
      if (!hit || hit.y < 0 || hit.y > innerHeight || hit.x < 0 || hit.x > W) continue;
      if (!within(hit.x, hit.y, shown(a)) || !within(hit.x, hit.y, shown(b))) continue;
      const top = document.elementFromPoint(hit.x, hit.y);
      if (!top || !(a.contains(top) || b.contains(top))) continue;
      out.push({ kind: "collision", sig: `${sig(a)} × ${sig(b)}`, detail: `${Math.round(hit.w)}×${Math.round(hit.h)}px at ${Math.round(hit.x)},${Math.round(hit.y)} scrollY ${Math.round(scrollY)}` });
    }
  }
  // Floating overlay over text: a small fixed element (a chat bubble, a
  // floating button; not a full-width bar or banner, which the page pads
  // for) that is the top layer over text in <main>. The collision check
  // above skips fixed elements, so this is the only place that sees it.
  const floats = [...document.body.querySelectorAll("*")].filter((el) => {
    if (getComputedStyle(el).position !== "fixed" || !vis(el) || el.closest("header")) return false;
    const r = el.getBoundingClientRect();
    return r.width < W * 0.6 && r.height < innerHeight * 0.4;
  }).filter((el, _, all) => !all.some((o) => o !== el && o.contains(el)));
  const main = document.querySelector("main");
  if (main && floats.length) {
    const texts = [...main.querySelectorAll("*")].filter((el) =>
      [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && vis(el) && !floats.some((f) => f.contains(el))).slice(0, 3000);
    for (const f of floats) {
      const fr = f.getBoundingClientRect();
      for (const t of texts) {
        // The glyphs' line boxes (a Range over the text nodes), not the
        // element's block box: a short right-aligned line in a full-width
        // <p> leaves the left of the box empty.
        let covered = false;
        for (const n of t.childNodes) {
          if (n.nodeType !== 3 || !n.textContent.trim() || covered) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const tr of range.getClientRects()) {
            const w = Math.min(fr.right, tr.right) - Math.max(fr.left, tr.left);
            const h = Math.min(fr.bottom, tr.bottom) - Math.max(fr.top, tr.top);
            if (w <= 4 || h <= 4) continue;
            const x = Math.max(fr.left, tr.left) + w / 2, y = Math.max(fr.top, tr.top) + h / 2;
            const top = document.elementFromPoint(x, y);
            if (top && f.contains(top)) { covered = true; break; }
          }
        }
        if (covered) out.push({ kind: "overlay", sig: sig(f), detail: `over ${sig(t)}` });
      }
    }
  }
  // Rows: a flex row whose in-flow children sit on more than one line. The
  // spread of centres (> 6px) alone also fires on an align-start row of
  // unequal heights, so a line break is required as well.
  const rows = [];
  for (const root of scope) {
    for (const el of root.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if (!/flex/.test(cs.display) || !/^row/.test(cs.flexDirection) || !vis(el)) continue;
      const kids = [...el.children].filter((k) => vis(k) && !/absolute|fixed/.test(getComputedStyle(k).position));
      if (kids.length < 2) continue;
      const rs = kids.map((k) => k.getBoundingClientRect());
      const cs2 = rs.map((r) => r.top + r.height / 2);
      const spread = Math.max(...cs2) - Math.min(...cs2);
      const sorted = [...rs].sort((p, q) => p.top - q.top);
      let lines = 1, bottom = sorted[0].bottom;
      for (const r of sorted.slice(1)) {
        if (r.top >= bottom - 2) { lines++; bottom = r.bottom; } else bottom = Math.max(bottom, r.bottom);
      }
      rows.push({ sig: sig(el), wrapped: spread > 6 && lines > 1, lines, width: Math.round(el.getBoundingClientRect().width) });
      if (rows.length > 800) break;
    }
  }
  return { W, out, rows };
}

/**
 * Measure the page at its current width: control labels (header, main, the
 * opened sheet) and layout failures. Opens «סינון» from the header on the
 * phone, from the row on desktop (whichever opener is visible), and closes it.
 */
export async function collectLayout(page, { openSheet = true } = {}) {
  // No catch here: a check that fails to read must not report "no labels".
  const header = await page.evaluate(labelsIn, { rootSel: "header", controlSel: CONTROL_SEL });
  const main = await page.evaluate(labelsIn, { rootSel: "main", controlSel: CONTROL_SEL });
  const failures = await page.evaluate(layoutFailures).catch((e) => ({ W: null, out: [], rows: [], error: String(e.message) }));
  let sheet = null;
  const opener = page
    .locator('[data-testid=header-discovery-filters], button[aria-controls="filter-sheet-panel"]')
    .filter({ visible: true })
    .first();
  if (openSheet && await opener.count().catch(() => 0)) {
    const panel = page.locator("#filter-sheet-panel").filter({ visible: true });
    // eslint-disable-next-line e2e-sticky/visible-before-click -- a best-effort probe of the sheet: the click may fail and is caught, and the report says when the sheet did not open
    await opener.click({ timeout: 5_000 }).catch(() => {});
    if (await panel.waitFor({ timeout: 5_000 }).then(() => true, () => false)) {
      sheet = await panel.evaluate((el, sel) => {
        const seen = new Set();
        for (const c of el.querySelectorAll(sel)) {
          if (!c.checkVisibility?.({ visibilityProperty: true })) continue;
          let l = c.getAttribute("aria-label") || (c.labels?.length ? c.labels[0].innerText : "") || c.innerText || "";
          l = l.replace(/\s+/g, " ").trim();
          if (l && l.length <= 40) seen.add(l);
        }
        return [...seen];
      }, CONTROL_SEL);
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden", timeout: 3_000 }).catch(() => {});
    }
  }
  return { header, main, sheet, ...failures };
}

/**
 * Pure: the findings for one page from its layouts by width
 * (`{ "390": collectLayout(...), "1280": ... }`). Widths missing a layout are
 * left out of every comparison.
 */
export function crossWidth(byWidth) {
  const widths = Object.keys(byWidth).filter((w) => byWidth[w]).sort((a, b) => a - b);
  const problems = [];
  for (const w of widths) {
    if (byWidth[w].error) problems.push(`[NOT CHECKED] Layout probe failed at ${w}: ${byWidth[w].error}`);
  }
  if (widths.length < 2) return problems;
  const phone = widths[0], desk = widths[widths.length - 1];

  // (1) Inventory. A label's key is its normalised text.
  const at = new Map(); // key → Set(width)
  const shown = new Map(); // key → first raw label
  for (const w of widths) {
    const L = byWidth[w];
    for (const raw of [...L.header, ...L.main, ...(L.sheet || [])]) {
      const k = normLabel(raw);
      if (!k) continue;
      if (!at.has(k)) { at.set(k, new Set()); shown.set(k, raw); }
      at.get(k).add(w);
    }
    if (L.sheet) {
      const row = new Set([...L.header, ...L.main].map(normLabel));
      for (const raw of L.sheet) {
        const k = normLabel(raw);
        if (k && row.has(k)) problems.push(`[MEDIUM] Row and sheet: «${raw}» is both on the page and in «סינון» at ${w}`);
      }
    }
  }
  for (const [k, ws] of at) {
    const raw = shown.get(k);
    if (ws.size === 1 && widths.length >= 3) {
      problems.push(`[MEDIUM] One width only: «${raw}» only at ${[...ws][0]}`);
    } else if (ws.has(phone) !== ws.has(desk)) {
      problems.push(`[MEDIUM] Phone ≠ desktop: «${raw}» at ${ws.has(phone) ? phone : desk} not at ${ws.has(phone) ? desk : phone} (at ${[...ws].join(", ")})`);
    }
  }

  // (2) Layout failures, grouped by kind + signature across widths.
  const fail = new Map();
  for (const w of widths) {
    for (const f of byWidth[w].out || []) {
      const key = `${f.kind}\u0000${f.sig}`;
      if (!fail.has(key)) fail.set(key, { ...f, by: new Map() });
      const by = fail.get(key).by;
      by.set(w, { detail: f.detail, n: (by.get(w)?.n ?? 0) + 1 });
    }
  }
  const NAME = { viewport: "Past the screen edge", container: "Past its container", collision: "Overlap", overlay: "Floating element covers text" };
  for (const f of fail.values()) {
    const small = f.by.size === 1 && widths.length >= 3 ? "[SMALL RANGE] " : "";
    const at = [...f.by].map(([w, { detail, n }]) => `${w} (${detail}${n > 1 ? ` ×${n}` : ""})`).join(", ");
    problems.push(`[HIGH] ${small}${NAME[f.kind]}: ${f.sig} at ${at}`);
  }
  // A row that is one line at some widths and wraps at others.
  const rows = new Map();
  for (const w of widths) for (const r of byWidth[w].rows || []) {
    if (!rows.has(r.sig)) rows.set(r.sig, {});
    const prev = rows.get(r.sig)[w];
    // Same-named rows (repeated cards) merge: wrapped anywhere counts, and
    // the narrowest copy is kept for the width comparison below.
    rows.get(r.sig)[w] = prev
      ? { ...prev, wrapped: prev.wrapped || r.wrapped, lines: Math.max(prev.lines, r.lines), width: Math.min(prev.width ?? r.width, r.width) }
      : r;
  }
  for (const [s, byW] of rows) {
    const wrapped = widths.filter((w) => byW[w]?.wrapped);
    const flat = widths.filter((w) => byW[w] && !byW[w].wrapped);
    if (wrapped.length && flat.length) {
      // Wrapping on a narrower screen than one where it fits is ordinary
      // reflow (LOW). Wrapping on a WIDER screen than one where it is a
      // single line is the PR #6632 case: the desktop bar in two rows while
      // the phone keeps one scrolling row (HIGH).
      // Only when the row itself is at least as wide there: a card row in a
      // 3-column grid is narrower at 1024 than at 390, and wraps by reflow.
      const inverted = wrapped.some((w) => flat.some((f) => Number(f) < Number(w) && (byW[w].width ?? 0) >= (byW[f].width ?? 0)));
      const small = wrapped.length === 1 && widths.length >= 3 ? "[SMALL RANGE] " : "";
      problems.push(`[${inverted ? "HIGH" : "LOW"}] ${small}Row wraps: ${s} on ${byW[wrapped[0]].lines} lines at ${wrapped.join(", ")}, one line at ${flat.join(", ")}`);
    }
  }
  return problems;
}

/**
 * Small-range failures between the fixed widths (ReDeCheck's fifth class):
 * the same page resized from 320 to 1440 in 40px steps, layout failures only
 * (no inventory, no sheet, no screenshot). Resizes the given page and puts
 * its viewport back.
 */
export const BAND = Array.from({ length: 29 }, (_, i) => 320 + i * 40);

export async function bandLayouts(page, band = BAND) {
  const back = page.viewportSize();
  const by = {};
  try {
    for (const w of band) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      by[w] = await page.evaluate(layoutFailures).catch((e) => ({ out: [], rows: [], error: String(e.message) }));
    }
  } finally {
    if (back) await page.setViewportSize(back);
  }
  return by;
}

/**
 * Pure: failures that show only inside a band of widths none of `fixed`
 * falls in, so the four-width check cannot see them. A failure seen at a
 * fixed width is the four-width check's to report. Rows: only a wrap at a
 * width where the row is at least as wide as at a narrower width where it is
 * one line (the inverted case); ordinary reflow is not reported here.
 */
export function bandFindings(by, fixed = WIDTHS.map(([w]) => Number(w))) {
  const ws = Object.keys(by).map(Number).sort((a, b) => a - b);
  const problems = [];
  const lo = ws[0], hi = ws[ws.length - 1];
  const missed = (set) => !fixed.some((f) => {
    // A fixed width lies in a run of `set` when the band steps around it are both in it.
    const below = ws.filter((w) => w <= f).pop(), above = ws.find((w) => w >= f);
    return below != null && above != null && set.has(below) && set.has(above);
  });
  const runs = (set) => {
    const out = [];
    for (const w of ws) {
      if (!set.has(w)) continue;
      const last = out[out.length - 1];
      if (last && ws[ws.indexOf(w) - 1] === last[1]) last[1] = w; else out.push([w, w]);
    }
    return out.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ");
  };
  for (const w of ws) if (by[w].error) problems.push(`[NOT CHECKED] Band probe failed at ${w}: ${by[w].error}`);
  const NAME = { viewport: "Past the screen edge", container: "Past its container", collision: "Overlap", overlay: "Floating element covers text" };
  const fail = new Map();
  for (const w of ws) for (const f of by[w].out || []) {
    const key = `${f.kind}\u0000${f.sig}`;
    if (!fail.has(key)) fail.set(key, { ...f, at: new Set() });
    fail.get(key).at.add(w);
  }
  for (const f of fail.values()) {
    if (f.at.size === ws.length || !missed(f.at)) continue;
    problems.push(`[HIGH] [BAND ${runs(f.at)}] ${NAME[f.kind]}: ${f.sig} (between the fixed widths, ${lo}–${hi} in steps)`);
  }
  const rows = new Map();
  for (const w of ws) for (const r of by[w].rows || []) {
    if (!rows.has(r.sig)) rows.set(r.sig, {});
    const prev = rows.get(r.sig)[w];
    rows.get(r.sig)[w] = prev ? { ...prev, wrapped: prev.wrapped || r.wrapped, width: Math.min(prev.width, r.width) } : r;
  }
  for (const [s, byW] of rows) {
    const bad = new Set(ws.filter((w) => byW[w]?.wrapped && ws.some((f) => f < w && byW[f] && !byW[f].wrapped && byW[w].width >= byW[f].width)));
    if (bad.size && missed(bad)) problems.push(`[HIGH] [BAND ${runs(bad)}] Row wraps on a wider screen than one where it fits: ${s}`);
  }
  return problems;
}
