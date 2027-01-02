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
  basket: "Basket", workshop: "ChefHat", plant: "PottedPlant", flower: "FlowerTulip", soap: "HandSoap",
  gift: "Gift", package: "Package", snack: "Popcorn", orange: "Orange", avocado: "Avocado", dates: "TreePalm",
  "gluten-free": "GrainsSlash", spirits: "Martini",
};

// Already on the site: the category icons.
const OWN = {
  oil: ["components/icons/FoodGlyphs.jsx", "OliveOil"],
  honey: ["components/icons/FoodGlyphs.jsx", "Hive"],
  apple: ["components/icons/FoodGlyphs.jsx", "Apple"],
  meat: ["components/icons/CategoryIcons.jsx", "Meat"],
  chocolate: ["components/icons/CategoryIcons.jsx", "Chocolate"],
  candle: ["components/icons/CategoryIcons.jsx", "Candle"],
};

// Drawn for this file, in the same line style (Sapir approved 28/12/2026).
const DRAWN = {
  "warm-bowl": '<path d="M3 13h18a9 7.5 0 0 1-6 7H9a9 7.5 0 0 1-6-7z"/><path d="M6 13V9.5h5V13M13 13V9.5h5V13"/><path d="M8.5 6.5c-1-1 1-1.7 0-3M15.5 6.5c-1-1 1-1.7 0-3"/>',
  roulade: '<circle cx="9.5" cy="13" r="6.5"/><path d="M9.5 13a1.2 1.2 0 0 1 1.2 1.2c0 1.3-1.2 2-2.3 1.8-1.7-.3-2.6-1.9-2.3-3.5.4-1.9 2.2-3 4-2.6 1.5.3 2.6 1.5 2.9 2.9"/><path d="M9.5 6.5h6a5.5 6.5 0 0 1 0 13h-6"/>',
  "dessert-cup": '<path d="M6 8h12l-1.5 12a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1z"/><path d="M6.6 12.5c1.8 1.3 3.6-1.3 5.4 0s3.6 1.3 5.4 0M7.1 16.5h9.8"/><path d="M8 8a4 4 0 0 1 8 0"/><circle cx="12" cy="3" r="1"/>',
  muffin: '<path d="M6 13l1.5 7.2a1 1 0 0 0 1 .8h7a1 1 0 0 0 1-.8L18 13"/><path d="M6 13a3 3 0 0 1-.6-5.6A6.8 6.8 0 0 1 18.6 7.4 3 3 0 0 1 18 13z"/><path d="M10 16l.4 2.5M14 16l-.4 2.5"/>',
};

// IconOven (MIT), each body copied verbatim; the upstream names are in LICENSES.md.
const ICONOVEN = {
  soy: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="m3.39 18.49l-.11-2.01q-.12-2 1.29-3.41l8.5-8.5q1.41-1.41 3.41-1.29l2.01.11q2 .12 2.12 2.12l.11 2.01q.12 2-1.29 3.41l-8.5 8.5q-1.41 1.41-3.41 1.29l-2.01-.11q-2-.12-2.12-2.12"/><circle cx="7.58" cy="16.42" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="16.42" cy="7.58" r="1.5"/></g>',
  pretzel: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="m7 18.25l5-5c2.5-2.5 2-9.25 4.75-9.5s4.5 2.25 4.5 5.75c0 6-4.25 11.25-9.25 11.25S2.75 15.5 2.75 9.5c0-3.5 1.75-6 4.5-5.75s2.25 7 4.75 9.5l5 5"/>',
  donut: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M3.25 11c0-3 3.9-5.25 8.75-5.25S20.75 8 20.75 11v2.5c0 3-3.9 5.25-8.75 5.25S3.25 16.5 3.25 13.5Z"/><path d="M8.5 10.25a3.5 1.5 0 1 0 7 0a3.5 1.5 0 1 0-7 0M3.5 14c.9 1 1.9 1 2.75 0c.75 1.75 2.25 1.75 3 0c.9 1 2.4 1 3.25 0c.75 1.75 2.25 1.75 3 0c.9 1 1.9 1 2.75 0m-12-4l1-.5m1-2L9 8m6.75-.5L15 8m2 1.75l.75.5"/></g>',
  macaron: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M3.5 9.25c0-2.25 3.8-4 8.5-4s8.5 1.75 8.5 4a.75.75 0 0 1-.75.75H4.25a.75.75 0 0 1-.75-.75"/><rect width="13.5" height="4" x="5.25" y="10" rx=".75"/><path d="M3.5 14.75a.75.75 0 0 1 .75-.75h15.5a.75.75 0 0 1 .75.75c0 2.25-3.8 4-8.5 4s-8.5-1.75-8.5-4"/></g>',
  candy: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="12" cy="12" r="4"/><path d="M7.75 10.75L4 7.5a.75.75 0 0 0-1.25.55v7.9A.75.75 0 0 0 4 16.5l3.75-3.25Zm8.5 0L20 7.5a.75.75 0 0 1 1.25.55v7.9a.75.75 0 0 1-1.25.55l-3.75-3.25Zm-6-1.5c1.5 1 2.25 3.5 1.75 5.5"/></g>',
  croissant: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3.5 16.5C2.75 10.75 7 6.25 12 6.25s9.25 4.5 8.5 10.25c-.1.75-.9 1-1.5.5l-3-2.5c-1.25 1.25-2.4 1.75-4 1.75s-2.75-.5-4-1.75L5 17c-.6.5-1.4.25-1.5-.5m5.75-8.25L10 13.5m4.75-5.25L14 13.5"/>',
  strawberry: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="1.5" d="M12 21.25c-3.75-1.5-7.75-5-7.75-9C4.25 10 6 8.5 8.25 8.5c1.5 0 2.5.5 3.75.5s2.25-.5 3.75-.5c2.25 0 4 1.5 4 3.75c0 4-4 7.5-7.75 9M12 9L8.75 5.5M12 9l3.25-3.5M12 9V2.75"/><path stroke-width="2" d="M9 12h.01M15 12h.01M12 14.75h.01M10 17.25h.01m3.99 0h.01"/></g>',
  grapes: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><circle cx="5.5" cy="7.5" r="2"/><circle cx="12" cy="7.5" r="2"/><circle cx="18.5" cy="7.5" r="2"/><circle cx="8.75" cy="13.25" r="2"/><circle cx="15.25" cy="13.25" r="2"/><circle cx="12" cy="19" r="2"/><path d="M12 5.5c0-1.5.75-2.75 2.5-2.75"/></g>',
  watermelon: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="1.5" d="M2.75 7.75h18.5a9.25 9.25 0 0 1-18.5 0"/><path stroke-width="1.5" d="M5.5 7.75a6.5 6.5 0 0 0 13 0"/><path stroke-width="2" d="M9 10h.01M12 12.25h.01M15 10h.01"/></g>',
  tomato: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M12 8.25c-1.25-.75-2.75-1-4-.75c-2.75.5-4.75 3-4.75 6.5c0 4 3.75 7 8.75 7s8.75-3 8.75-7c0-3.5-2-6-4.75-6.5c-1.25-.25-2.75 0-4 .75"/><path d="m12.15 3.32l.76 1.66q.15.31.5.35l1.81.22q.35.04.09.28l-1.34 1.24q-.26.24-.19.58l.36 1.79q.06.34-.24.17l-1.59-.89q-.31-.17-.62 0l-1.59.89q-.3.17-.24-.17l.36-1.79q.07-.34-.19-.58L8.69 5.83q-.26-.24.09-.28l1.81-.22q.35-.04.5-.35l.76-1.66q.15-.32.3 0"/></g>',
  eggplant: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M14.5 7.5c2 1.25 2.5 3.5 1.75 5.75c-1.25 3.75-4 6.5-7.5 7.5c-2.75.75-5-1-5-3.5c0-2 1.25-3.25 3-4.5c2-1.5 3.25-3 4.25-4.5c.75-1.25 2-1.75 3.5-.75"/><path d="M12.75 8.25c.5-2 2.25-3.25 4.25-3c.25 2-1 3.75-3 4.25m3-4.25L19.25 3"/></g>',
  onion: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M12 2.75c.5 1.75 1.25 2.75 2.75 3.5c3.25 1.5 5 4 5 7c0 3.5-3.5 5.5-7.75 5.5s-7.75-2-7.75-5.5c0-3 1.75-5.5 5-7c1.5-.75 2.25-1.75 2.75-3.5"/><path d="M10 9c-2 1.4-2.75 2.75-2.75 4.25c0 1 .35 1.9 1 2.6M14 9c2 1.4 2.75 2.75 2.75 4.25c0 1-.35 1.9-1 2.6M12 18.75v2.5M9.25 18.5l-1 2.25m6.5-2.25l1 2.25"/></g>',
  corn: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M12 2.75c2 0 3.25 2.75 3.25 6.5v2a3.25 3.25 0 0 1-6.5 0v-2c0-3.75 1.25-6.5 3.25-6.5M9.05 6.5h5.9m-6.2 2.75h6.5M8.85 12h6.3M12 21.25C8.75 21.25 6.25 19 5.75 15c2.75.5 5 2 6.25 4.25C13.25 17 15.5 15.5 18.25 15c-.5 4-3 6.25-6.25 6.25"/>',
  pumpkin: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M12 7c1.5-.75 3.5-1 5.25-.25c2.75 1.25 4 4 4 7s-1.5 6-4.5 6.75C15 21 13.5 20.75 12 20c-1.5.75-3 1-4.75.5c-3-.75-4.5-3.5-4.5-6.75s1.25-5.75 4-7C8.5 6 10.5 6.25 12 7"/><path d="M12 7V4.75c0-1 .5-1.5 1.5-2m-4.75 4.5C7.25 9.25 7 11.5 7 13.75s.5 4.5 1.75 6m6.5-12.5c1.5 2 1.75 4.25 1.75 6.5s-.5 4.5-1.75 6"/></g>',
  mushroom: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="1.5" d="M3.25 11.5a8.75 8 0 0 1 17.5 0a1.25 1.25 0 0 1-1.25 1.25h-15a1.25 1.25 0 0 1-1.25-1.25M9 15h6l.5 4.5a1.5 1.5 0 0 1-1.5 1.75h-4a1.5 1.5 0 0 1-1.5-1.75Z"/><path stroke-width="2" d="M8 8.75h.01m5.49-2h.01M16 10h.01"/></g>',
  noodles: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M4 10.75h16a.75.75 0 0 1 .75.8A8.75 8.75 0 0 1 16 18.7v1.55a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V18.7a8.75 8.75 0 0 1-4.75-7.15a.75.75 0 0 1 .75-.8m5.5 0L18.25 3m-5 7.75l7-5"/><path d="M7 14.25c.9.75 1.6.75 2.5 0s1.6-.75 2.5 0s1.6.75 2.5 0s1.6-.75 2.5 0"/></g>',
  pasta: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M2.75 17h18.5c-.5 2.5-3 4.25-6 4.25h-6.5c-3 0-5.5-1.75-6-4.25M11 6.5a4.75 3.5 0 1 1 0 7a4.75 3.5 0 1 1 0-7"/><path d="M6.25 9.75c3 1 6.5 1 9.5 0m-6.5 3.65c-.75 1.25.75 2.35 0 3.6m4.8-9.68l4.57-4.57"/></g>',
  dumpling: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3.5 15c1.25 2.5 4.5 3.75 8.5 3.75s7.25-1.25 8.5-3.75a2.83 2.83 0 0 0-1.62-4.26a3.1 3.1 0 0 0-4.25-2.64a3.26 3.26 0 0 0-5.26 0a3.1 3.1 0 0 0-4.25 2.64A2.83 2.83 0 0 0 3.5 15m6-6.25l.75 2m4.25-2l-.75 2m-8 .75l1.5 1.25m11-1.25l-1.5 1.25M3 21.25h18"/>',
  sushi: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M3.07 11.32v-.57Q3.09 9 4.75 8.44L9.34 6.9q1.66-.56 3.41-.6l4.84-.12q1.75-.04 2.37 1.6l.2.52q.62 1.64-1.1 1.94L4.77 12.77q-1.72.3-1.7-1.45m3.08-1.69l1.56 1.96m2.78-3.23l1.57 1.95m2.95-2.24l1.57 1.96m-8.37 4.92l8.36-1.47q2.71-.48 3.52 2.15l.16.52q.81 2.63-1.9 3.11l-9.84 1.73q-2.71.48-2.85-2.27l-.02-.54q-.14-2.75 2.57-3.23"/>',
  milk: '<path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M6.25 10.5L9 5.75h6l2.75 4.75v9A1.75 1.75 0 0 1 16 21.25H8a1.75 1.75 0 0 1-1.75-1.75ZM10 3.25h4M6.25 10.5h11.5M10 15.25h4"/>',
  sausage: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="M5.51 16.12A15 15 0 0 1 16.12 5.51a3 3 0 0 1 1.55 5.8a9 9 0 0 0-6.36 6.36a3 3 0 0 1-5.8-1.55"/><path d="M9.61 14A12 12 0 0 1 14 9.61"/></g>',
  olives: '<g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5"><path d="m3.5 20.5l15-15M14 10l2 2m-7 3l1.5 1.75M8 16q.34-4.37-4-5q-.34 4.37 4 5m4-4q1.13-4.19-3-5.5q-1.13 4.19 3 5.5m4-4q1.43-3.84-2.5-5q-1.43 3.84 2.5 5m2.5-2.5q2.89.64 2.25-2.25q-2.89-.64-2.25 2.25"/><circle cx="17.5" cy="13.5" r="2.25"/><circle cx="12" cy="18.75" r="2"/></g>',
};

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
  if (id in ICONOVEN) return { viewBox: "0 0 24 24", body: ICONOVEN[id] };
  throw new Error(`no drawing for ${id}`);
}

const symbols = GROUP_ICONS.map(({ id }) => {
  const { viewBox, body } = drawing(id);
  return `<symbol id="${id}" viewBox="${viewBox}">${body}</symbol>`;
});
writeFileSync(at("public/icons/product-groups.svg"), `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join("\n")}\n</svg>\n`);
console.log(`${symbols.length} icons`);
