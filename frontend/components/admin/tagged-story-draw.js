// @ts-check
/// <reference path="../../types/browser-globals.d.ts" />
/**
 * Module:   tagged-story-draw
 * Purpose:  Draws Mehamakor's own 1080×1920 Instagram story about a business
 *           whose post Sapir approves (MEH-4467, 29/12/2026), in one of eleven
 *           designs. Five are posters (story-print/posters.js, sketch.js,
 *           gouache.js). In the other six, drawn here, the business's photo, as
 *           it is, is the sun over a grower's fields, or behind the laid table of
 *           a business that makes what it sells: printed ink by ink
 *           (story-print/print-kit.js) under a watercolour sky at sunrise, noon or
 *           sunset. All show what it sells and carry its @handle on a sign.
 * Does NOT: upload or publish (components/admin/PostStory.jsx sends it with the
 *           approval; services/social_publisher.py posts it).
 * Related:  components/StoryCardCanvas.jsx (fonts, mark, helpers);
 *           story-print/landscape.js (the fields), story-print/table.js (the table),
 *           story-print/words.js (the words);
 *           public/story-skies/ (painted once with p5.brush, see its README).
 */

import playpenHebrewUrl from "@/app/fonts/playpen-sans-hebrew-hebrew.woff2";
import playpenLatinUrl from "@/app/fonts/playpen-sans-hebrew-latin.woff2";
import suezHebrewUrl from "@/app/fonts/suez-one-hebrew.woff2";
import suezLatinUrl from "@/app/fonts/suez-one-latin.woff2";
import { drawCover, drawMark, loadFaces, loadFonts, loadImage } from "@/components/StoryCardCanvas";
import { GOUACHE } from "./story-print/gouache";
import { KINDS } from "./story-print/poster-kinds";
import { FLAT_POSTERS } from "./story-print/posters";
import { SKETCH } from "./story-print/sketch";
import { TABLE_Y, isTable, onBoards } from "./story-print/table";
import { furrow, inkPieces, landscape } from "./story-print/landscape";
import { hasDoodles, sceneFor } from "./story-print/scene";
import {
  H, W, TAU, blob, slab, carve, cut, hill, hillLine, oneShape, nib, outline, paperSheet, print, printPlate, rngFor, scratch, shade,
} from "./story-print/print-kit";
import { LOGO_PETALS, MID, SIGN_Y, handleOnSign, nameLines, placeAndFood, posterWords, widthOf, writeLines } from "./story-print/words";

/** @typedef {import("./story-print/print-kit").Ctx} Ctx */
/** @typedef {import("./story-print/print-kit").Ink} Ink */
/** @typedef {import("./story-print/print-kit").Point} Point */
/** @typedef {import("./story-print/landscape").Time} Time */
/** @typedef {import("./story-print/landscape").Tones} Tones */
/** @typedef {import("./story-print/words").Story} Story */
/** @typedef {import("./story-print/words").Layout} Layout */
/** @typedef {{ inks: Ink[], far: Tones, mid: Tones, field: Tones, furrow: Ink, ring: Ink, shadow: Ink }} Palette */

const SUN = { x: MID, y: 1088, r: 350 };
const MARK = 124;
const CREAM = "#F2EDE3";

/** @type {Time[]} */
const TIMES = ["dawn", "noon", "dusk"];
/** Every design, in the order of the days: a sky with its time and number, or a
 * poster. A post every second day still meets both kinds.
 * @type {({ time: Time, sky: number } | import("./story-print/posters").Poster)[]} */
const DESIGNS = [
  { time: "dawn", sky: 1 }, FLAT_POSTERS[0],
  { time: "noon", sky: 1 }, { time: "dusk", sky: 1 }, SKETCH,
  FLAT_POSTERS[1], { time: "dawn", sky: 2 }, { time: "noon", sky: 2 },
  GOUACHE, FLAT_POSTERS[2], { time: "dusk", sky: 2 },
];
export const STORY_DESIGNS = DESIGNS.length;
/** Where the designs a business may pick for its own story stand in DESIGNS
 * (components/producer/StoryDesignPicker.jsx). @type {Record<string, number>} */
export const STORY_DESIGN_AT = { stripes: 1, landscape: 2, sketch: 4, food: 5, gouache: 8, stamp: 9 };

/** @param {Story} story */
const kindOf = ({ categories = [], vegan }) => sceneFor(categories, vegan);
/** @param {Story} story @param {number} design */
function designFor(story, design) {
  const chosen = DESIGNS[design % STORY_DESIGNS];
  return chosen === SKETCH && !hasDoodles(story) ? DESIGNS[0] : chosen;
}
/** The letters only some posters use. */
const FACES = {
  hand: { name: "Story Hand", hebrew: playpenHebrewUrl, latin: playpenLatinUrl },
  suez: { name: "Story Suez", hebrew: suezHebrewUrl, latin: suezLatinUrl },
};

/** @type {Record<Time, Palette>} */
const PALETTES = {
  dawn: {
    inks: ["yellow", "orange", "pink", "green", "indigo"],
    far: { pink: 0.35, indigo: 0.22 }, mid: { green: 0.55, yellow: 0.5 }, field: { green: 0.95, yellow: 0.75 },
    furrow: "indigo", ring: "orange", shadow: "pink",
  },
  noon: {
    inks: ["yellow", "blue", "orange", "green", "indigo"],
    far: { blue: 0.6, green: 0.3 }, mid: { green: 0.7, yellow: 0.8 }, field: { yellow: 1, orange: 0.42 },
    furrow: "orange", ring: "yellow", shadow: "orange",
  },
  dusk: {
    inks: ["yellow", "orange", "pink", "violet", "indigo"],
    far: { violet: 0.7, pink: 0.3 }, mid: { indigo: 0.55, pink: 0.5 }, field: { indigo: 0.62, pink: 0.75 },
    furrow: "orange", ring: "pink", shadow: "orange",
  },
};

// The table of a business that grows nothing (story-print/table.js).
// A checked cloth is mostly paper, boards are wood.
const TABLE = { orange: 0.14, yellow: 0.22 };
const CLOTH = { yellow: 0.06 };

/* ── the words ── */

/** Where every word of a design goes. @param {Ctx} ctx @param {Story} story @param {number} [design] @returns {Layout} */
export function storyLayout(ctx, story, design = 0) {
  const chosen = designFor(story, design);
  return "draw" in chosen ? posterWords(ctx, story, chosen.words) : skyWords(ctx, story);
}

/** @param {Ctx} ctx @param {Story} story @returns {Layout} */
function skyWords(ctx, story) {
  const kickerWidth = widthOf(ctx, story.kicker, { weight: 600, size: 46 });
  const { size, lines } = nameLines(ctx, story.name, { one: 150, two: 104 });
  const top = 362 + size * 0.8;
  const name = lines.map((text, i) => ({ text, x: MID, y: top + i * size * 1.02, size, weight: 800 }));
  return {
    kicker: { text: story.kicker, x: MID - 44, y: 308, size: 46, weight: 600 },
    mark: { x: MID + kickerWidth / 2 + 22, y: 294 },
    name,
    meta: { ...placeAndFood(ctx, story), x: MID, y: name[name.length - 1].y + 72, weight: 600 },
    ...handleOnSign(ctx, story, { weight: 600, max: 52, width: 780 }),
  };
}

/* ── the picture ── */

/** @param {number} x @param {number} b @param {number} h @param {import("./story-print/print-kit").Rng} r */
function cypress(x, b, h, r) {
  /** @type {Point[]} */
  const left = [];
  /** @type {Point[]} */
  const right = [];
  for (let i = 0; i <= 9; i += 1) {
    const w = h * 0.13 * Math.sin(Math.PI * Math.min(1, 0.12 + (i / 9) * 0.88)) ** 0.7 * (0.85 + r() * 0.3);
    left.push([x - w, b - (h * i) / 9]);
    right.unshift([x + w * 0.9, b - (h * i) / 9]);
  }
  return cut([...left, [x + 2, b - h * 1.06], ...right], r, 3, 6);
}

/** @param {number} x @param {number} y @param {number} s @param {import("./story-print/print-kit").Rng} r */
function cloud(x, y, s, r) {
  const puffs = [[-70, 8, 30], [-28, -14, 44], [26, -8, 38], [70, 10, 27]];
  return oneShape(...puffs.map(([dx, dy, k]) => blob(x + dx * s, y + dy * s, k * s * 1.25, k * s, r)), slab(x - 86 * s, y + 6 * s, 172 * s, 28 * s));
}

/** The rays: long and short in turn. */
function sunRays() {
  const rays = new Path2D();
  for (let i = 0; i < 44; i += 1) {
    const [a, b] = [(i / 44) * TAU + 0.04, (i / 44) * TAU + 0.04 + TAU / 88];
    const [near, far] = [SUN.r + 46, SUN.r + (i % 2 ? 72 : 92)];
    rays.moveTo(SUN.x + Math.cos(a) * near, SUN.y + Math.sin(a) * near);
    rays.lineTo(SUN.x + Math.cos(a) * far, SUN.y + Math.sin(a) * far);
    rays.lineTo(SUN.x + Math.cos(b) * far, SUN.y + Math.sin(b) * far);
    rays.lineTo(SUN.x + Math.cos(b) * near, SUN.y + Math.sin(b) * near);
    rays.closePath();
  }
  return rays;
}

/** A board as wide as the handle needs: nailed to two posts in a field, and on
 * a table a small board standing by itself, over its own shadow.
 * @param {number} width @param {import("./story-print/print-kit").Rng} r @param {boolean} table */
function woodSign(width, r, table) {
  const [x0, x1] = [MID - width / 2, MID + width / 2];
  /** @type {Point[]} */
  const corners = [[x0, 1474], [MID, 1470], [x1, 1476], [x1 + 3, 1535], [x1 - 2, 1596], [MID, 1600], [x0, 1594], [x0 - 4, 1535]];
  /** @type {Point[]} */
  const edge = corners.flatMap(([x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length];
    /** @type {Point[]} */
    const third = [[x, y], [(x * 2 + nx) / 3, (y * 2 + ny) / 3], [(x + nx * 2) / 3, (y + ny * 2) / 3]];
    return third;
  });
  const grain = [0, 1, 2, 3, 4].map((i) =>
    nib([[x0 - 9, 1487 + i * 24], [MID - width * 0.1, 1484 + i * 24 + (i % 2 ? 5 : -4)], [x1 + 9, 1488 + i * 24]], () => 1.3),
  );
  return {
    board: cut(edge, r, 2, 3),
    posts: table
      ? blob(MID, 1602, width * 0.53, 17, r, 2, 18)
      : oneShape(...[-0.32, 0.32].map((at) => nib([[MID + width * at, 1580], [MID + width * at + 2, 1650], [MID + width * at - 1, 1735]], () => 9))),
    grain: oneShape(...grain),
    nails: oneShape(...[-0.44, 0.44].map((at) => blob(MID + width * at, 1535, 5.5, 5.5, r, 0.4, 8))),
  };
}

/** Every shape of the story, cut once and used by all the plates.
 * @param {Time} time @param {Layout} layout @param {import("./story-print/landscape").Scene} scene */
function cutShapes(time, layout, scene) {
  const r = rngFor(`shapes${time}`);
  const lines = {
    far: hillLine(1180, { amp: 70, freq: 4 }, r),
    mid: hillLine(1275, { amp: 55, freq: 3, tilt: 0.06 }, r),
    field: hillLine(1375, { amp: 26, freq: 2.2, tilt: -0.05 }, r),
  };
  const table = () => TABLE_Y;
  const hills = { far: hill(lines.far), mid: hill(lines.mid), field: hill(isTable(scene) ? table : lines.field) };
  const stars = Array.from({ length: 90 }, () => [r() * W, r() * 900, 1.8 + r() * 3.6]).filter(([x, y]) => y < 215 || x < 80 || x > 1000);
  /** @type {Record<Time, Path2D[]>} */
  const inSky = {
    dawn: [],
    noon: [cloud(165, 170, 0.9, r), cloud(960, 712, 0.72, r), cloud(105, 790, 0.75, r)],
    dusk: [oneShape(...stars.map(([x, y, k]) => blob(x, y, k, k, r, 0.3, 6)))],
  };
  return {
    scene,
    hills,
    inSky: inSky[time],
    sun: blob(SUN.x, SUN.y, SUN.r, SUN.r, r, 3, 26),
    ring: blob(SUN.x, SUN.y, SUN.r + 24, SUN.r + 24, r, 4, 26),
    halo: [[46, 12], [68, 7], [86, 4]].map(([d, line]) => ({ path: blob(SUN.x, SUN.y, SUN.r + d, SUN.r + d, r, 3, 26), line })),
    rays: sunRays(),
    cypresses: isTable(scene) ? [] : [[70, 250], [128, 310], [186, 215], [905, 190], [948, 240]].map(([x, h]) => cypress(x, lines.mid(x) + 35, h, r)),
    furrows: oneShape(...Array.from({ length: 31 }, (_, i) => nib(furrow(i - 15), (u) => 1 + u * u * 11))),
    props: landscape(scene, time, r, lines.mid),
    sign: woodSign(layout.sign, r, isTable(scene)),
  };
}
/** @typedef {ReturnType<typeof cutShapes>} Shapes */

/** The sun's ring and what is round it. @param {Ctx} g @param {Ink} ink @param {Time} time @param {Shapes} s */
function inkSun(g, ink, time, s) {
  if (ink !== PALETTES[time].ring) return;
  if (time === "dusk") s.halo.forEach(({ path, line }) => outline(g, path, line));
  else print(g, s.rays);
  carve(g, s.ring);
  print(g, s.ring);
  carve(g, s.sun);
}

/** The three hills, each in front of the one before it. @param {Ctx} g @param {Ink} ink @param {Time} time @param {Shapes} s */
function inkLand(g, ink, time, { scene, hills, cypresses, props, furrows }) {
  const palette = PALETTES[time];
  /** @param {Path2D} path @param {number | undefined} tone @param {[number, number, number]} fade from, to, how light at the top */
  const ground = (path, tone, [y0, y1, start]) => {
    carve(g, path);
    if (tone) shade(g, path, y0, y1, [[0, tone * start], [1, tone * 1.1]]);
  };
  // Behind a table there is only the sky.
  if (isTable(scene)) {
    ground(hills.field, (onBoards(scene) ? TABLE : CLOTH)[ink], [1360, 1900, 0.9]);
    inkPieces(g, ink, props.near);
    return;
  }
  ground(hills.far, palette.far[ink], [1130, 1400, 0.6]);
  ground(hills.mid, palette.mid[ink], [1130, 1400, 0.6]);
  for (const tree of cypresses) {
    carve(g, tree);
    if (ink === "green") print(g, tree);
    if (ink === "indigo") {
      print(g, tree, time === "dusk" ? 1 : 0.8);
      scratch(g, tree, rngFor(`bark${time}`));
    }
  }
  inkPieces(g, ink, props.mid);
  ground(hills.field, palette.field[ink], [1360, 1900, 0.75]);
  inkFurrows(g, ink, palette.furrow, hills.field, furrows);
  inkPieces(g, ink, props.near);
}

/** @param {Ctx} g @param {Ink} ink @param {Ink} color @param {Path2D} field @param {Path2D} furrows */
function inkFurrows(g, ink, color, field, furrows) {
  g.save();
  g.clip(field);
  if (ink === color) print(g, furrows, 0.95);
  else if (ink === "green" || ink === "yellow" || ink === "violet") {
    // A light edge along each furrow.
    g.translate(7, 3);
    carve(g, furrows);
  }
  g.restore();
}

/** @param {Ctx} g @param {Ink} ink @param {Shapes} s */
function inkSign(g, ink, { sign, props }) {
  carve(g, sign.posts);
  if (ink === "indigo") print(g, sign.posts, 0.9);
  if (ink === "orange") print(g, sign.posts, 0.8);
  carve(g, sign.board);
  if (ink === "yellow") print(g, sign.board, 0.12);
  if (ink === "orange") {
    g.save();
    g.clip(sign.board);
    print(g, sign.grain, 0.5);
    g.restore();
  }
  inkPieces(g, ink, props.air);
  if (ink === "indigo") {
    print(g, sign.nails);
    outline(g, sign.board, 5);
  }
}

/** The words on their plates. By day dark letters with a second ink a little
 * off behind the name; at sunset only that shadow (the letters are cream).
 * @param {Ctx} g @param {Ink} ink @param {Time} time @param {Layout} at */
function inkWords(g, ink, time, at) {
  const { shadow } = PALETTES[time];
  if (time === "dusk") {
    if (ink === shadow || ink === "indigo") {
      writeLines(g, at.name, [-6, 6]);
      g.save();
      g.globalCompositeOperation = "destination-out";
      writeLines(g, at.name);
      g.restore();
    }
  } else {
    if (ink === shadow) writeLines(g, at.name, [-6, 5]);
    if (ink === "indigo") writeLines(g, [at.kicker, ...at.name, at.meta]);
  }
  if (ink === "indigo") writeLines(g, [at.handle]);
}

/** Puts a picture inside a shape. @param {Ctx} ctx @param {Path2D} shape @param {() => void} draw */
function inside(ctx, shape, draw) {
  ctx.save();
  ctx.clip(shape);
  draw();
  ctx.restore();
}

/** Everything under the ink: paper, the painted sky, the photo, and paper again
 * wherever something stands in front of them.
 * @param {Ctx} ctx @param {CanvasImageSource} sky @param {any} photo @param {Shapes} s */
function underTheInk(ctx, sky, photo, s) {
  const paper = paperSheet();
  const lay = () => ctx.drawImage(paper, 0, 0);
  lay();
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  // The painted skies end where the hills begin; a table's edge is lower.
  ctx.drawImage(sky, 0, 0, W, isTable(s.scene) ? H * 1.14 : H);
  ctx.restore();
  for (const shape of [...s.inSky, s.ring]) inside(ctx, shape, lay);
  // A little larger than the sun: a thin line on a photo's border stays out.
  inside(ctx, s.sun, () => drawCover(ctx, photo, SUN.x - SUN.r - 8, SUN.y - SUN.r - 8, SUN.r * 2 + 16, SUN.r * 2 + 16));
  const { hills, props } = s;
  const solid = [...props.mid, ...(isTable(s.scene) ? props.near : []), ...props.air].filter((piece) => !piece.line && !piece.over && !piece.within).map((piece) => piece.path);
  for (const shape of [...(isTable(s.scene) ? [] : [hills.far, hills.mid]), hills.field, ...s.cypresses, ...solid]) inside(ctx, shape, lay);
}

/** The paper's grain over a poster. @param {Ctx} ctx @param {import("./story-print/print-kit").Rng} r */
function grain(ctx, r) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  if (!g) return;
  const image = g.createImageData(W, H);
  for (let i = 0; i < image.data.length; i += 4) {
    const speck = r();
    if (speck > 0.9) image.data.set([255, 246, 224, speck > 0.996 ? 166 : 46], i);
  }
  g.putImageData(image, 0, 0);
  ctx.drawImage(canvas, 0, 0);
}

/** The landscape or the table, printed ink by ink under its sky.
 * @param {Ctx} ctx @param {{ story: Story, photo: any, sky: any, time: Time, layout: Layout }} o */
function printSky(ctx, { story, photo, sky, time, layout }) {
  const shapes = cutShapes(time, layout, kindOf(story));
  underTheInk(ctx, sky, photo, shapes);
  for (const ink of PALETTES[time].inks) {
    printPlate(ctx, ink, time, {
      draw: (g) => {
        inkSun(g, ink, time, shapes);
        inkLand(g, ink, time, shapes);
        inkSign(g, ink, shapes);
      },
      letters: (g) => inkWords(g, ink, time, layout),
    });
  }
  if (time === "dusk") {
    ctx.fillStyle = CREAM;
    writeLines(ctx, [layout.kicker, ...layout.name, layout.meta]);
  }
  drawMark(ctx, layout.mark.x, layout.mark.y, MARK, time === "dusk" ? undefined : LOGO_PETALS);
}

/**
 * Draws the story. False when there is no 2D context, or the photo or the sky
 * did not load, so a post is never approved with half a story.
 * @param {HTMLCanvasElement} canvas
 * @param {Story} story
 * @param {number} [design] 0…STORY_DESIGNS-1
 * @returns {Promise<boolean>}
 */
export async function drawTaggedStory(canvas, story, design = 0) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const chosen = designFor(story, design);
  const poster = "draw" in chosen ? chosen : null;
  const [photo, sky] = await Promise.all([
    // The approved photo exactly as it is on the row: no second transformation.
    loadImage(story.photoUrl),
    "sky" in chosen ? loadImage(`/story-skies/${chosen.time}-${chosen.sky}.webp`) : null,
    loadFonts({ rubik: true }),
    poster?.fonts ? loadFaces([FACES[poster.fonts]]) : null,
  ]);
  if (!photo || (!poster && !sky)) return false;
  // Several posts may wait on one screen: the page breathes between two drawings.
  await new Promise((done) => setTimeout(done));
  canvas.width = W;
  canvas.height = H;
  const layout = storyLayout(ctx, story, design);
  if ("sky" in chosen) {
    printSky(ctx, { story, photo, sky, time: chosen.time, layout });
    return true;
  }
  const r = rngFor(`${story.name}${design % STORY_DESIGNS}`);
  chosen.draw({ g: ctx, r, photo, at: layout, kind: KINDS[kindOf(story)] });
  grain(ctx, r);
  return true;
}
