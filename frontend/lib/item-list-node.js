// @ts-check
/**
 * Module:   item-list-node
 * Purpose:  The schema.org ItemList of a page that draws a list of businesses.
 * Does NOT: choose which businesses: the page passes the ones it shows.
 * Related:  lib/seo.js (the list and holiday pages' structured data).
 * History:  MEH-4467 (moved out of lib/seo.js, which is over 1,000 lines).
 */

/**
 * The businesses a page draws, as an ItemList. Only what the page shows: a
 * longer list than the reader sees is what Google's Rich Results test flags.
 * @param {{ name: string, pageUrl: string, items: {name: string, url: string}[], description?: string }} args
 */
export function buildItemListNode({ name, pageUrl, items, description }) {
  const entries = Array.isArray(items) ? items : [];
  return {
    "@type": "ItemList",
    "@id": `${pageUrl}#itemlist`,
    name,
    description,
    numberOfItems: entries.length,
    itemListElement: entries.map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      url: it.url,
    })),
  };
}
