// @ts-check
/**
 * Module:   crate
 * Purpose:  A sheet off the screen for the painted poster (gouache.js). The
 *           crate-label design that gave this file its name is gone (Sapir
 *           29/12/2026, MEH-4467).
 * Does NOT: draw anything.
 */

/** @typedef {import("./print-kit").Ctx} Ctx */

/** @param {number} w @param {number} h @returns {{ canvas: HTMLCanvasElement, g: Ctx }} */
export function newSheet(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w);
  canvas.height = Math.ceil(h);
  return { canvas, g: /** @type {Ctx} */ (canvas.getContext("2d")) };
}
