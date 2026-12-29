// @ts-check
/**
 * Module:   poster-kinds
 * Purpose:  What each kind of business gets on the story posters (MEH-4467):
 *           its goods, the doodles of the same goods, the shape of the photo's
 *           frame, and a colour theme.
 * Does NOT: decide the kind (landscape.js sceneFor, which also keeps animals and
 *           their products away from a vegan business) or draw.
 * Related:  poster-food.js, poster-doodles.js.
 */

import * as food from "./poster-food";

/** @typedef {import("./poster-brush").Food} Food */
/** @typedef {import("./poster-doodles").DoodleName} DoodleName */
/** @typedef {import("./landscape").Scene} Scene */
/** @typedef {"tomato"|"slice"|"comb"|"round"} Frame */
/**
 * ink: words and the stamp. page: behind the big food. crate, paint: the colours
 * of the crate label and of the painted poster.
 * @typedef {{ ink: string, stripe: string, ring: string, page: string,
 *   crate: { deep: string, sky: [string, string, string], name: string, side: string },
 *   paint: { ground: string, ink: string, stripe: string } }} Theme
 */
/** `goods`: seven, the first one leads. `edge`: stands at both sides of the photo.
 * @typedef {{ theme: Theme, frame: Frame, edge: Food, goods: Food[], doodles: DoodleName[] }} Kind */

const CREAM = "#FFF0CF";

/** @satisfies {Record<string, Theme>} */
const THEMES = {
  green: {
    ink: "#14572A", stripe: "#5C9C35", ring: "#14572A", page: CREAM,
    crate: { deep: "#10284A", sky: ["#F9D65C", "#F08A24", "#C23B22"], name: "#FFD84A", side: "#B3261E" },
    paint: { ground: "#E79AB3", ink: "#A31621", stripe: "#E8793A" },
  },
  blue: {
    ink: "#23448F", stripe: "#2E5FC4", ring: "#2E5FC4", page: "#BCD3F0",
    crate: { deep: "#4A1420", sky: ["#FFE9A8", "#F2B441", "#C9702A"], name: "#FFF0C4", side: "#1F4E79" },
    paint: { ground: "#F0C35A", ink: "#1F3F8F", stripe: "#2F6B52" },
  },
  pink: {
    ink: "#8E1F3F", stripe: "#F6A9B8", ring: "#E8447C", page: CREAM,
    crate: { deep: "#0E4448", sky: ["#FFF0D2", "#F9B9B0", "#DF6A7C"], name: "#FFF0D2", side: "#B01E4E" },
    paint: { ground: "#8FBFC4", ink: "#8E1F3F", stripe: "#D9486B" },
  },
  gold: {
    ink: "#7A3A0C", stripe: "#FBC934", ring: "#E88A12", page: "#FFE7A3",
    crate: { deep: "#123B3A", sky: ["#FFF3B8", "#FBC02D", "#D9701E"], name: "#FFE27A", side: "#A33A12" },
    paint: { ground: "#7FB0C9", ink: "#7A2E0C", stripe: "#E5A21F" },
  },
  wine: {
    ink: "#6B1A2E", stripe: "#E58C6A", ring: "#B3261E", page: "#F9D9C4",
    crate: { deep: "#1F3324", sky: ["#FFE3B0", "#EE9A5A", "#A93A38"], name: "#FFE3A0", side: "#7A1B33" },
    paint: { ground: "#EDB08A", ink: "#6B1A2E", stripe: "#3E7466" },
  },
  lilac: {
    ink: "#4B2A66", stripe: "#C7A6D8", ring: "#7A4A9E", page: "#EBDDF2",
    crate: { deep: "#2E1F4A", sky: ["#FFF1D6", "#E9B7D3", "#9A6BB5"], name: "#FFF0D2", side: "#3F6B4A" },
    paint: { ground: "#CDBBE3", ink: "#4B2A66", stripe: "#7FA86B" },
  },
};

const {
  apple, baguette, honeyBee, beer, beetJar, cabbage, cakeSlice, candle, carrot, cheeseRound, cheeseWedge, cherry, chili, citrus, cookie, croissant,
  cucumber, cupcake, cutBerry, cutTomato, dipper, donut, dropper, egg, eggplant, daisy, friedEgg, garlic, grapes, heirloom, honeyJar, honeycomb, bigLeaf,
  lavenderStems, loaf, milkBottle, oilBottle, olive, onion, pepper, jarOfPickles, plate, pomegranate, soupPot, pretzel, sausage, slice, soap, sprig, steak,
  strawberry, tomato, wheat, wineBottle, wineGlass,
} = food;

/** @type {Record<Scene, Kind>} */
export const KINDS = {
  crops: {
    theme: THEMES.green, frame: "tomato", edge: bigLeaf,
    goods: [tomato(), cutTomato, pepper(), heirloom, eggplant, cucumber, pepper("yellow")],
    doodles: ["tomatoes", "carrot", "chili", "peas", "cucumber", "eggplant", "onion", "lemon", "cabbage", "garlic"],
  },
  orchard: {
    theme: THEMES.pink, frame: "round", edge: cherry,
    goods: [apple(), citrus("orange"), pomegranate, apple("green"), grapes, citrus(), strawberry],
    doodles: ["apple", "citrus", "cherries", "pomegranate", "lemon", "grapes", "berry"],
  },
  honey: {
    theme: THEMES.gold, frame: "comb", edge: daisy(),
    goods: [honeyJar, honeycomb, daisy(), honeyBee, dipper, daisy("pink"), honeycomb],
    doodles: ["honey", "bee", "comb", "flower", "dipper", "bee", "cup", "lemon", "heart"],
  },
  olives: {
    theme: THEMES.green, frame: "round", edge: bigLeaf,
    goods: [oilBottle, olive(), tomato(), olive("dark"), slice, garlic, citrus()],
    doodles: ["oil", "olives", "toast", "garlic", "lemon", "tomatoes", "onion"],
  },
  goats: {
    theme: THEMES.blue, frame: "round", edge: daisy(),
    goods: [cheeseWedge, cheeseRound, milkBottle, cheeseWedge, slice, tomato(), cheeseRound],
    doodles: ["cheese", "milk", "wheel", "flower", "toast", "olives", "cheese", "wheat"],
  },
  bread: {
    theme: THEMES.blue, frame: "slice", edge: wheat,
    goods: [loaf, slice, croissant, pretzel, baguette, loaf, croissant],
    doodles: ["loaf", "wheat", "croissant", "cup", "pretzel", "toast", "jam", "pin", "heart", "wheat"],
  },
  cakes: {
    theme: THEMES.pink, frame: "round", edge: cherry,
    goods: [strawberry, donut(), cakeSlice, cookie, cupcake, cutBerry, donut("choc")],
    doodles: ["cupcake", "cherries", "donut", "cake", "berry", "whisk", "cookie", "heart", "cup", "berry"],
  },
  kitchen: {
    theme: THEMES.wine, frame: "round", edge: bigLeaf,
    goods: [soupPot, onion, plate, tomato(), chili, garlic, carrot],
    doodles: ["pot", "chili", "plate", "onion", "spoon", "tomatoes", "carrot", "garlic", "heart"],
  },
  pickles: {
    theme: THEMES.green, frame: "round", edge: chili,
    goods: [jarOfPickles, cucumber, beetJar, cabbage, garlic, onion, carrot],
    doodles: ["pickles", "cabbage", "garlic", "cucumber", "chili", "carrot", "onion"],
  },
  hens: {
    theme: THEMES.gold, frame: "round", edge: wheat,
    goods: [egg(), friedEgg, egg("cream"), egg("hole"), wheat, egg(), friedEgg],
    doodles: ["egg", "fried", "wheat", "toast", "egg", "flower", "spoon", "tomatoes", "heart"],
  },
  pasture: {
    theme: THEMES.wine, frame: "round", edge: bigLeaf,
    goods: [steak, sausage, tomato(), onion, garlic, chili, steak],
    doodles: ["steak", "pot", "sausage", "garlic", "chili", "onion", "steak", "tomatoes"],
  },
  drinks: {
    theme: THEMES.wine, frame: "round", edge: bigLeaf,
    goods: [grapes, wineBottle, beer, citrus("orange"), wineGlass, grapes, citrus()],
    doodles: ["glass", "grapes", "beer", "wine", "citrus", "lemon", "grapes"],
  },
  lavender: {
    theme: THEMES.lilac, frame: "round", edge: lavenderStems,
    goods: [daisy(), lavenderStems, dropper, daisy("pink"), sprig, citrus(), daisy("lilac")],
    doodles: ["lavender", "flower", "drops", "sprig", "cup", "lemon", "lavender", "flower"],
  },
  care: {
    theme: THEMES.lilac, frame: "round", edge: lavenderStems,
    goods: [soap, daisy("pink"), candle, soap, dropper, daisy(), candle],
    doodles: ["soap", "lavender", "candle", "drops", "flower", "lemon", "heart"],
  },
  // Any other business: a mixed basket, with nothing from animals.
  market: {
    theme: THEMES.green, frame: "round", edge: bigLeaf,
    goods: [tomato(), citrus(), loaf, apple(), eggplant, pepper("yellow"), pomegranate],
    doodles: ["tomatoes", "loaf", "lemon", "jam", "apple", "carrot", "wheat", "heart", "olives"],
  },
};
