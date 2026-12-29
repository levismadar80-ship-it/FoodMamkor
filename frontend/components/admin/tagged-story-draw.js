// @ts-check
/// <reference path="../../types/browser-globals.d.ts" />
/**
 * Module:   tagged-story-draw
 * Purpose:  Draws Mehamakor's own 1080×1920 Instagram story about a business
 *           whose post Sapir approves (MEH-4467, 29/12/2026). Three designs, so
 *           stories in a row do not look alike: a card on the whole photo, the
 *           photo over a green block, and the photo framed under a big name.
 *           The photo and the type do the work, with no drawn decoration
 *           (Sapir, the same day: «האתרים הגדולים לא עושים את הדברים האלו»).
 * Does NOT: upload or publish (components/admin/PostStory.jsx sends it with the
 *           approval; services/social_publisher.py posts it).
 * Related:  components/StoryCardCanvas.jsx: fonts, mark and helpers come from
 *           there, as in components/producer/feed-post-draw.js.
 *           The words sit on a plain ground, never on the photo: photos carry
 *           labels and light areas of their own.
 */

import { drawCover, drawMark, fitName, loadFonts, loadImage, roundRect } from "@/components/StoryCardCanvas";
import { BRAND_NAME } from "@/lib/constants";
import { COLOR } from "@/lib/color-tokens";
import SHARED from "@/lib/server-constants.json";

const W = 1080;
const H = 1920;
const FACE = `"Rubik", sans-serif`;
const WHITE = "#FFFFFF";
const SIDE = 84;
const CARD_SIDE = 48;
// The handle's line, on the height the server tags (user_tags).
const TAG_Y = SHARED.story_tag.y * H;

/** @typedef {CanvasRenderingContext2D} Ctx */
/** @typedef {{ photoUrl: string, name: string, city?: string|null, categories?: string[], handle: string, kicker: string }} Story */
/** @typedef {{ main: string, meta: string, dark?: boolean }} Ink */
/** @typedef {{ side: number, row: number, name: number, ink: Ink }} Block */

const ON_LIGHT = { main: COLOR.primary, meta: COLOR.text };
const ON_GREEN = { main: WHITE, meta: WHITE, dark: true };

// public/logo.svg, the mark for a light ground:
// [rotation°, opacity, petal, seed, seed opacity]
/** @type {[number, number, string, string, number][]} */
const LIGHT_PETALS = [
  [36, 0.94, COLOR.primary, "#7BAA90", 0.5],
  [108, 0.94, "#C8632E", "#EAA378", 0.5],
  [180, 0.94, "#C99846", "#E8C788", 0.5],
  [252, 0.94, "#D9C8B0", "#1F4A3A", 0.2],
  [324, 0.94, "#5A8F73", "#A3C7B3", 0.5],
];

/** The largest size at which `text` is one line, or null.
 * @param {Ctx} ctx @param {string} text @param {{ width: number, max: number, min: number, weight: number }} fit */
function oneLineSize(ctx, text, { width, max, min, weight }) {
  for (let size = max; size >= min; size -= 2) {
    ctx.font = `${weight} ${size}px ${FACE}`;
    if (ctx.measureText(text).width <= width) return size;
  }
  return null;
}

/** One line when it fits at a good size, else two smaller ones.
 * @param {Ctx} ctx @param {string} text @param {number} width */
function nameLines(ctx, text, width) {
  const size = oneLineSize(ctx, text, { width, max: 104, min: 76, weight: 700 });
  if (size) return { size, lines: [text] };
  return fitName(ctx, text, width, { max: 80, min: 56, face: `700 {size}px ${FACE}` });
}

/** City · categories in one line; what does not fit is left out whole.
 * @param {Ctx} ctx @param {Story} story @param {number} width */
function metaLine(ctx, { city, categories = [] }, width) {
  for (const count of [2, 1, 0]) {
    const text = [city, ...categories.slice(0, count)].filter(Boolean).join(" · ");
    if (oneLineSize(ctx, text, { width, max: 40, min: 32, weight: 400 })) return text;
  }
  return "";
}

/** @param {Ctx} ctx @param {string} color @param {string} font */
function type(ctx, color, font) {
  ctx.fillStyle = color;
  ctx.font = `${font} ${FACE}`;
}

/** The label on the reading side, the logo on the other, on one line.
 * @param {Ctx} ctx @param {string} kicker @param {Block} at */
function drawTopRow(ctx, kicker, { side, row, ink }) {
  type(ctx, ink.main, "500 40px");
  ctx.textAlign = "right";
  ctx.fillText(kicker, W - side, row);
  type(ctx, ink.main, "800 44px");
  ctx.textAlign = "left";
  ctx.fillText(BRAND_NAME, side, row);
  const wide = ctx.measureText(BRAND_NAME).width;
  drawMark(ctx, side + wide + 40, row - 14, 58, ink.dark ? undefined : LIGHT_PETALS);
}

/** Name (up to two lines) with city · categories under it; gives the line it ends on.
 * @param {Ctx} ctx @param {Story} story @param {Block} at */
function drawName(ctx, story, { side, name: top, ink }) {
  const width = W - side * 2;
  ctx.textAlign = "right";
  ctx.fillStyle = ink.main;
  const name = nameLines(ctx, story.name, width);
  let y = top + name.size * 0.8;
  for (const line of name.lines) {
    ctx.fillText(line, W - side, y);
    y += name.size * 1.04;
  }
  ctx.fillStyle = ink.meta;
  const end = y - name.size * 1.04 + 64;
  ctx.fillText(metaLine(ctx, story, width), W - side, end);
  return end;
}

/** @param {Ctx} ctx @param {string} handle @param {Block} at */
function drawHandle(ctx, handle, { side, ink }) {
  type(ctx, ink.main, "600 42px");
  ctx.textAlign = "right";
  // U+2066…U+2069: the @ stays at the left of the handle on an RTL canvas.
  ctx.fillText(`\u2066@${handle}\u2069`, W - side, TAG_Y + 14);
}

/** @param {Ctx} ctx @param {Story} story @param {Block} at */
function drawWords(ctx, story, at) {
  drawTopRow(ctx, story.kicker, at);
  const end = drawName(ctx, story, at);
  drawHandle(ctx, story.handle, at);
  return end;
}

/** The whole photo, with a plain card on its lower part.
 * @param {Ctx} ctx @param {any} photo @param {Story} story */
function drawCardOnPhoto(ctx, photo, story) {
  // A little past the edges: a thin line on a photo's border stays out.
  drawCover(ctx, photo, -11, -20, W + 22, H + 40);
  ctx.fillStyle = COLOR.background;
  roundRect(ctx, CARD_SIDE, 1112, W - CARD_SIDE * 2, 500, 36);
  ctx.fill();
  drawWords(ctx, story, { side: CARD_SIDE + 52, row: 1204, name: 1262, ink: ON_LIGHT });
}

/** The photo from edge to edge, over a block of our green.
 * @param {Ctx} ctx @param {any} photo @param {Story} story */
function drawPhotoOverGreen(ctx, photo, story) {
  ctx.fillStyle = COLOR.primary;
  ctx.fillRect(0, 0, W, H);
  drawCover(ctx, photo, 0, 0, W, 1090);
  drawWords(ctx, story, { side: SIDE, row: 1190, name: 1256, ink: ON_GREEN });
}

/** A big name on cream, and the photo framed under it.
 * @param {Ctx} ctx @param {any} photo @param {Story} story */
function drawNameOverPhoto(ctx, photo, story) {
  ctx.fillStyle = COLOR.background;
  ctx.fillRect(0, 0, W, H);
  const top = drawWords(ctx, story, { side: SIDE, row: 316, name: 384, ink: ON_LIGHT }) + 64;
  const [w, h] = [W - SIDE * 2, TAG_Y - 66 - top];
  ctx.save();
  roundRect(ctx, SIDE, top, w, h, 36);
  ctx.clip();
  drawCover(ctx, photo, SIDE, top, w, h);
  ctx.restore();
}

const DESIGNS = [drawCardOnPhoto, drawPhotoOverGreen, drawNameOverPhoto];
export const STORY_DESIGNS = DESIGNS.length;

/**
 * Draws the story. False when there is no 2D context or the photo did not
 * load, so a post is never approved with a story that has no photo.
 * @param {HTMLCanvasElement} canvas
 * @param {Story} story
 * @param {number} [design] 0…STORY_DESIGNS-1
 * @returns {Promise<boolean>}
 */
export async function drawTaggedStory(canvas, story, design = 0) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  await loadFonts({ rubik: true });
  // The approved photo exactly as it is on the row: no second transformation.
  const photo = await loadImage(story.photoUrl);
  if (!photo) return false;
  canvas.width = W;
  canvas.height = H;
  ctx.direction = "rtl";
  DESIGNS[design % STORY_DESIGNS](ctx, photo, story);
  return true;
}
