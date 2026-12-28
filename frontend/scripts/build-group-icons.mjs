/**
 * Builds public/icons/product-groups.svg, one <symbol> per icon of
 * lib/product-group-icons.js. Run after adding an icon there:
 *   node scripts/build-group-icons.mjs
 * One static file, so the business page loads no icon code for its chips.
 * Sources and licences: lib/icons/LICENSES.md.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as Phosphor from "@phosphor-icons/react/dist/ssr";
import { GROUP_ICONS } from "../lib/product-group-icons.js";

const at = (/** @type {string} */ p) => new URL(`../${p}`, import.meta.url);
const LINE = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';

const PHOSPHOR = {
  bread: "Bread", cake: "Cake", cookie: "Cookie", "ice-cream": "IceCream", cherries: "Cherries", carrot: "Carrot",
  leaf: "Leaf", pepper: "Pepper", bowl: "BowlFood", soup: "BowlSteam", pot: "CookingPot", sandwich: "Hamburger",
  pizza: "Pizza", cheese: "Cheese", egg: "Egg", fish: "FishSimple", jar: "Jar", nuts: "Acorn", grains: "Grains",
  coffee: "Coffee", tea: "TeaBag", wine: "Wine", beer: "BeerBottle", drink: "PintGlass", tray: "ForkKnife",
  basket: "Basket", workshop: "ChalkboardTeacher", plant: "PottedPlant", flower: "FlowerTulip", soap: "HandSoap",
  gift: "Gift", package: "Package",
};

// Already on the site: the category icons.
const OWN = {
  oil: ["components/icons/FoodGlyphs.jsx", "OliveOil"],
  honey: ["components/icons/FoodGlyphs.jsx", "Hive"],
  apple: ["components/icons/FoodGlyphs.jsx", "Apple"],
  meat: ["components/CategoryIcons.jsx", "Meat"],
  chocolate: ["components/CategoryIcons.jsx", "Chocolate"],
};

// Drawn for this file, in the same line style (Sapir approved 28/12/2026).
const DRAWN = {
  "warm-bowl": '<path d="M3 13h18a9 7.5 0 0 1-6 7H9a9 7.5 0 0 1-6-7z"/><path d="M6 13V9.5h5V13M13 13V9.5h5V13"/><path d="M8.5 6.5c-1-1 1-1.7 0-3M15.5 6.5c-1-1 1-1.7 0-3"/>',
  roulade: '<circle cx="9.5" cy="13" r="6.5"/><path d="M9.5 13a1.2 1.2 0 0 1 1.2 1.2c0 1.3-1.2 2-2.3 1.8-1.7-.3-2.6-1.9-2.3-3.5.4-1.9 2.2-3 4-2.6 1.5.3 2.6 1.5 2.9 2.9"/><path d="M9.5 6.5h6a5.5 6.5 0 0 1 0 13h-6"/>',
  "dessert-cup": '<path d="M6 8h12l-1.5 12a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1z"/><path d="M6.6 12.5c1.8 1.3 3.6-1.3 5.4 0s3.6 1.3 5.4 0M7.1 16.5h9.8"/><path d="M8 8a4 4 0 0 1 8 0"/><circle cx="12" cy="3" r="1"/>',
  muffin: '<path d="M6 13l1.5 7.2a1 1 0 0 0 1 .8h7a1 1 0 0 0 1-.8L18 13"/><path d="M6 13a3 3 0 0 1-.6-5.6A6.8 6.8 0 0 1 18.6 7.4 3 3 0 0 1 18 13z"/><path d="M10 16l.4 2.5M14 16l-.4 2.5"/>',
};

// Iconoven «soybean» (MIT), copied verbatim.
const SOY = { viewBox: "0 0 24 24", body: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="m3.39 18.49l-.11-2.01q-.12-2 1.29-3.41l8.5-8.5q1.41-1.41 3.41-1.29l2.01.11q2 .12 2.12 2.12l.11 2.01q.12 2-1.29 3.41l-8.5 8.5q-1.41 1.41-3.41 1.29l-2.01-.11q-2-.12-2.12-2.12"/><circle cx="7.58" cy="16.42" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="16.42" cy="7.58" r="1.5"/></g>' };

/** @param {string} file @param {string} name */
function vendored(file, name) {
  const src = readFileSync(at(file), "utf8");
  const start = src.search(new RegExp(`function ${name}\\(`));
  if (start < 0) throw new Error(`${name} is not in ${file}`);
  const code = src.slice(start, src.indexOf("\n}", start));
  const paths = [...code.matchAll(/<path d="([^"]+)"/g)].map((m) => `<path d="${m[1]}"/>`).join("");
  if (!paths) throw new Error(`${name}: no paths`);
  return name === "Hive" ? { viewBox: "0 -960 960 960", body: `<g fill="currentColor">${paths}</g>` } : { viewBox: "0 0 24 24", body: `<g ${LINE}>${paths}</g>` };
}

/** @param {string} id */
function drawing(id) {
  if (id in PHOSPHOR) {
    const svg = renderToStaticMarkup(createElement(Phosphor[PHOSPHOR[id]]));
    return { viewBox: "0 0 256 256", body: `<g fill="currentColor">${svg.replace(/^<svg[^>]*>|<\/svg>$/g, "").replace(/><\/path>/g, "/>")}</g>` };
  }
  if (id in OWN) return vendored(OWN[id][0], OWN[id][1]);
  if (id in DRAWN) return { viewBox: "0 0 24 24", body: `<g ${LINE}>${DRAWN[id]}</g>` };
  if (id === "soy") return SOY;
  throw new Error(`no drawing for ${id}`);
}

const symbols = GROUP_ICONS.map(({ id }) => {
  const { viewBox, body } = drawing(id);
  return `<symbol id="${id}" viewBox="${viewBox}">${body}</symbol>`;
});
writeFileSync(at("public/icons/product-groups.svg"), `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join("\n")}\n</svg>\n`);
console.log(`${symbols.length} icons`);
