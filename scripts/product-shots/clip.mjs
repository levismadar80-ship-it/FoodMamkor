/**
 * Module:   product-shots/clip
 * Purpose:  A clip is a slow pan over one long picture of a screen, or a fade
 *           between a few pictures. Builds its frames and encodes it (ffmpeg).
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sharp } from "./lib.mjs";

const FPS = 30;
const ease = (t) => t * t * (3 - 2 * t);

/**
 * @param {{ png: Buffer, scale: number, view: {width: number, height: number}, size: {width: number, height: number},
 *           stops: Array<{ y: number, hold: number, move?: number }>, crf?: number }} c
 *   `stops` in page pixels: where the pan rests, for how long, and how long it moves on.
 */
export async function pan({ png, scale, view, size, stops, crf = 25 }) {
  const { height } = await sharp(png, { limitInputPixels: false }).metadata();
  const box = { width: Math.round(view.width * scale), height: Math.round(view.height * scale) };
  const frame = (y) =>
    sharp(png, { limitInputPixels: false })
      .extract({ left: 0, top: Math.max(0, Math.min(Math.round(y * scale), height - box.height)), ...box })
      .resize({ ...size, fit: "fill" }).removeAlpha();
  const frames = async function* () {
    for (const [i, s] of stops.entries()) {
      const rest = await frame(s.y).raw().toBuffer();
      for (let k = 0; k < Math.round(s.hold * FPS); k++) yield rest;
      const next = stops[i + 1];
      const n = next ? Math.round(s.move * FPS) : 0;
      for (let k = 1; k < n; k++) yield frame(s.y + (next.y - s.y) * ease(k / n)).raw().toBuffer();
    }
  };
  const rests = await Promise.all(stops.map((s) => frame(s.y).png().toBuffer()));
  return { frames, rests, size, crf, stills: await sheet(rests, size) };
}

/** A fade between whole pictures of the same size. */
export async function fade({ pngs, size, hold, crf = 25 }) {
  const rests = await Promise.all(pngs.map((p) => sharp(p).resize({ ...size, fit: "fill" }).removeAlpha().png().toBuffer()));
  const raws = await Promise.all(rests.map((p) => sharp(p).raw().toBuffer()));
  const frames = async function* () {
    for (const [i, a] of raws.entries()) {
      for (let k = 0; k < Math.round(hold * FPS); k++) yield a;
      const b = raws[i + 1];
      for (let k = 1; b && k < 15; k++) yield Buffer.from(a.map((v, j) => v + ((b[j] - v) * k) / 15));
    }
  };
  return { frames, rests, size, crf, stills: await sheet(rests, size) };
}

/** The screens a clip rests on, one under the other: what the next run compares. */
const sheet = (rests, size) =>
  sharp({ create: { width: size.width, height: size.height * rests.length, channels: 3, background: "#fff" } })
    .composite(rests.map((input, i) => ({ input, left: 0, top: i * size.height })))
    .webp({ quality: 60, effort: 6 }).toBuffer();

export const posterOf = (clip) => sharp(clip.rests[0]).webp({ quality: 84, effort: 6 }).toBuffer();

export async function encodeClip({ frames, size, crf }) {
  const file = join(mkdtempSync(join(tmpdir(), "clip-")), "clip.mp4");
  const ffmpeg = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", `${size.width}x${size.height}`,
    "-r", String(FPS), "-i", "-", "-c:v", "libx264", "-crf", String(crf), "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file],
  { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((ok, bad) => { ffmpeg.on("error", bad); ffmpeg.on("close", (c) => (c ? bad(new Error(`ffmpeg ended with ${c}`)) : ok())); });
  for await (const f of frames()) if (!ffmpeg.stdin.write(f)) await new Promise((r) => ffmpeg.stdin.once("drain", r));
  ffmpeg.stdin.end();
  await done;
  return readFileSync(file);
}
