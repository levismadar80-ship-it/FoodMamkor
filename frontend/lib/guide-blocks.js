// @ts-check
// MEH-3623: the three business guides each carried the same buildBlocks():
// turn a page's block outline into the translated blocks GuideArticle renders.
// The outline (which block, which key) stays in each page.

/**
 * @typedef {{ label?: string, key?: string, href?: string, tip?: string } | null} GuideTermSpec
 * @typedef {{ type: string, key?: string, id?: string, count?: number, href?: string, terms?: GuideTermSpec[], term?: GuideTermSpec, list?: any }} GuideBlockSpec
 * @param {GuideBlockSpec[]} structure
 * @param {(key: string) => string} t  translator scoped to the guide's namespace
 */
/** A term spec → its words: a plain name stays, `key` and `tip` are translated. */
function termOf(x, t) {
  if (!x) return null;
  return { label: x.key ? t(x.key) : x.label, href: x.href, ...(x.tip ? { tip: t(x.tip) } : {}) };
}

export function buildGuideBlocks(structure, t) {
  return structure.map((b) => {
    if (b.type === "hr") return b;
    // A closed section: its own title, and one list built like any other block.
    if (b.type === "details") {
      return {
        type: "details",
        key: b.key,
        id: b.id,
        text: t(`body.${b.key}`),
        ...(b.term ? { term: termOf(b.term, t) } : {}),
        list: buildGuideBlocks([b.list], t)[0],
      };
    }
    if (b.count !== undefined) {
      return {
        type: b.type,
        key: b.key,
        items: Array.from({ length: b.count }, (_, i) => t(`body.${b.key}.i${i}`)),
        // Sapir 9/12/2026: an item may end with the industry term in small type,
        // linked to its source. A plain name stays as is; `key` is translated.
        ...(b.terms
          ? { terms: b.terms.map((x) => termOf(x, t)) }
          : {}),
      };
    }
    // `key` stays on the block so a dashboard link can be placed after it
    // (lib/guide-dashboard-links.js, MEH-4121 follow-up).
    // MEH-4405: an external `link` block carries its URL from the outline.
    return {
      type: b.type,
      key: b.key,
      text: t(`body.${b.key}`),
      // Design pass 3 (10/12): a numbered section's anchor, for the jump row
      // and the «סעיף N» links in GuideArticle.
      ...(b.id ? { id: b.id } : {}),
      ...(b.href ? { href: b.href } : {}),
      ...(b.term ? { term: termOf(b.term, t) } : {}),
    };
  });
}
