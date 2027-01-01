// @ts-check
/**
 * Module:   scene
 * Purpose:  What a business sells, as the scene its story shows (MEH-4467).
 * Does NOT: draw it (landscape.js, table.js, poster-kinds.js). Imports nothing,
 *           so the dashboard's picker asks it without loading the drawing.
 */

/** @typedef {import("./landscape").Scene} Scene */
/** @typedef {{ categories?: string[], vegan?: boolean }} Sells */

/** The first category that has a landscape decides. @type {[RegExp, Scene][]} */
const SCENE_BY_CATEGORY = [
  [/דבש/, "honey"],
  [/שמן|שמנים|זית/, "olives"],
  [/גבינ|חלב/, "goats"],
  [/ירק/, "crops"],
  [/פירות/, "orchard"],
  [/לחם|לחמים/, "bread"],
  [/עוג|שוקולד/, "cakes"],
  [/בישול|מוכנים/, "kitchen"],
  [/כבוש/, "pickles"],
  [/ביצים/, "hens"],
  [/בשר/, "pasture"],
  [/יין|משקאות/, "drinks"],
  [/מרפא|תבלינ/, "lavender"],
  [/סבונ|קוסמטיקה|נרות/, "care"],
];

const ANIMALS = new Set(["goats", "hens", "pasture"]);

/** Vegan cheese is in the dairy category too, so a vegan business gets no animals.
 * @param {string[]} categories @param {boolean} [vegan] @returns {Scene} */
export function sceneFor(categories, vegan = false) {
  for (const name of categories) {
    const scene = SCENE_BY_CATEGORY.find(([words]) => words.test(name))?.[1];
    if (scene && !(vegan && ANIMALS.has(scene))) return scene;
  }
  return "market";
}

/** A meat farm gets its fields and cows, never doodles of meat (Sapir 29/12).
 * @param {Sells} story */
export const hasDoodles = ({ categories = [], vegan }) => sceneFor(categories, vegan) !== "pasture";
