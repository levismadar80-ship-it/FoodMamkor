// @ts-check
/**
 * Module:   ProductShots.test
 * Purpose:  Every picture and clip of our own screens is taken by the computer
 *           (scripts/product-shots), so none can go stale without anyone
 *           knowing. A picture put in by hand fails here.
 * Related:  lib/product-shots.json · docs/features/product-shots.md
 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import PRODUCT_SHOTS from "@/lib/product-shots.json";
import { RECIPES } from "../../scripts/product-shots/recipes.mjs";
import { sharp } from "../../scripts/product-shots/lib.mjs";
import { SITE_PICTURES } from "../e2e/marketing/_site-pictures-list.mjs";
import BY_HAND from "../../scripts/product-shots/by-hand.json";

const PUBLIC = join(process.cwd(), "public");
// The guides and /join/orders have their own script and test (SitePictures.test.js).
const FOLDERS = ["join", "images/join"];
const theirs = SITE_PICTURES.map((row) => `/${row.file}`);
const files = FOLDERS.flatMap((folder) =>
  /** @type {string[]} */ (readdirSync(join(PUBLIC, folder), { recursive: true }))
    .filter((name) => /\.(webp|png|jpe?g|avif|mp4|webm)$/.test(name))
    .map((name) => `/${folder}/${name}`),
);
const shots = Object.entries(/** @type {Record<string, { src: string, poster?: string, width: number, height: number }>} */ (PRODUCT_SHOTS));
const taken = shots.flatMap(([, shot]) => [shot.src, shot.poster].filter(Boolean));
const byHand = [...BY_HAND.photos_not_screens, ...BY_HAND.no_longer_shown];

describe("pictures of our own screens", () => {
  it("each has a recipe, and each recipe has its file", () => {
    expect(RECIPES.map((recipe) => recipe.id).sort()).toEqual(shots.map(([id]) => id).sort());
  });

  it("none was put in by hand: take it with a recipe in scripts/product-shots/recipes.mjs", () => {
    expect(files.length).toBeGreaterThan(taken.length);
    expect(files.filter((file) => !taken.includes(file) && !theirs.includes(file) && !byHand.includes(file))).toEqual([]);
  });

  it("a picture has one owner: this script or site-pictures.mjs", () => {
    expect(theirs.length).toBeGreaterThan(5);
    expect(taken.filter((file) => theirs.includes(file))).toEqual([]);
  });

  it("the list of old pictures only shrinks: a file that is gone or has a recipe now leaves it", () => {
    expect(byHand.filter((file) => !files.includes(file) || taken.includes(file))).toEqual([]);
  });

  it.each(shots)("%s: the file is there, in the size the page leaves room for", async (_id, shot) => {
    expect(existsSync(join(PUBLIC, shot.src)), shot.src).toBe(true);
    const { width, height } = await sharp(join(PUBLIC, shot.poster ?? shot.src)).metadata();
    expect({ width, height }).toEqual({ width: shot.width, height: shot.height });
  });
});
