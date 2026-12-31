// @ts-check
/// <reference path="../types/browser-globals.d.ts" />
"use client";

/**
 * MEH-53: Instagram story card generator (1080×1920px), composed in-browser
 * with the Canvas API.
 *
 * MEH-2589 redesign ("magazine cover"):
 *   - Business photo full-bleed (1080×1500, cover-fit), fading into brand
 *     green #1f4a3a at the bottom. No photo → brand-green ground + large mark.
 *   - Brand lockup (mark + מהמקור) at the top, just below Instagram's header.
 *   - Cream label pill, then the business name in Frank Ruhl Libre 900,
 *     120px shrinking to 76px to fit two lines (then «…»), then
 *     city · first two categories in Heebo 44px.
 *   - Every line of text sits between STORY_SAFE_TOP and STORY_SAFE_BOTTOM —
 *     Instagram's own UI covers the band above (progress bar, account row)
 *     and below (reply bar).
 *   - No printed URL: text in a story image is not clickable. The link goes
 *     on as an Instagram link sticker in the empty band under the city line.
 */

import { useEffect, useRef, useState } from "react";
import { Camera, DownloadSimple, X, ShareNetwork } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { INSTAGRAM_HANDLE } from "@/lib/brand-profiles";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
// MEH-1250: retire native alert() on the async upload-error path (toast idiom).
import { showToast } from "@/lib/toast";
import { BRAND_NAME } from "@/lib/constants";
// MEH-1267: canonical public domain (MEH-1242 PR4). mehamakor.online is the
// staging alias — never the public-facing address; SITE_URL is mehamakor.co.il.
// Used by the caption only; the card itself carries no URL (MEH-2589).
import { SITE_URL } from "@/lib/env";
// MEH-2043: the same committed binaries app/fonts.js feeds to next/font/local
// (MEH-2029 provenance: byte-for-byte copies of what next/font/google last
// emitted — see app/fonts/README.md). Canvas 2D's `font` property can't go
// through next/font/local itself (it publishes a CSS variable + class, not a
// URL a FontFace can load), so this imports the raw files directly — Next's
// static-asset loader resolves each import to its build URL. Each family's
// hebrew and latin subsets are loaded under the SAME family name below,
// exactly like fonts.js's dual-call pattern, so the browser's own
// glyph-coverage matching picks hebrew vs. latin per character.
// MEH-2589: Heebo replaces DM Sans for the small lines — DM Sans has no Hebrew
// glyphs, so city/category text used to fall back to whatever system font the
// phone had.
import frankRuhlLibreHebrewUrl from "@/app/fonts/frank-ruhl-libre-hebrew.woff2";
import frankRuhlLibreLatinUrl from "@/app/fonts/frank-ruhl-libre-latin.woff2";
import heeboHebrewUrl from "@/app/fonts/heebo-hebrew.woff2";
import heeboLatinUrl from "@/app/fonts/heebo-latin.woff2";
import rubikHebrewUrl from "@/app/fonts/rubik-hebrew.woff2";
import rubikLatinUrl from "@/app/fonts/rubik-latin.woff2";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import useCopied from "@/lib/use-copied";
import { saveCanvasImage } from "@/lib/canvas-image";
import { COLOR } from "@/lib/color-tokens";
import { isCloudinaryUrl } from "@/lib/cloudinary";
import Pressable from "@/components/ui/Pressable";
import CaptionPreview from "@/components/producer/CaptionPreview";
import ListLoadError from "@/components/ui/ListLoadError";
import { sharePicture } from "@/lib/share-picture";

const W = 1080;
const H = 1920;
const STORY_JPEG_QUALITY = 0.92;
// Bare host for the caption (SITE_URL is the full https:// origin).
const SITE_HOST = SITE_URL.replace(/^https?:\/\//, "");

// Instagram story chrome: ~250px on top, ~340px at the bottom (the larger,
// ad-placement figure, so organic stories are covered too).
export const STORY_SAFE_TOP = 250;
export const STORY_SAFE_BOTTOM = H - 340;

const GREEN = COLOR.primary;
const GREEN_DEEP = "#1f4a3a";
const CREAM = COLOR.background;
const SERIF = `"Frank Ruhl Libre", serif`;
const SANS = `"Heebo", sans-serif`;
const PHOTO_H = 1500;
const SIDE = 90;
// The mark from public/logo-inverted.svg (the variant for brand-green
// grounds), drawn as paths rather than loaded as an <img>: an SVG image can
// taint the canvas in some WebKit builds, which would make toDataURL — and so
// download and the Cloudinary upload — throw, and Firefox refuses drawImage
// for an SVG with no intrinsic size. Values copied from the SVG; viewBox
// -60 -60 120 120. [rotation°, opacity, petal fill, seed fill, seed opacity]
const MARK_PETAL_D =
  "M 0,-44 C 10,-44 13,-32 11,-20 C 9,-12 5,-8 0,-6 C -5,-8 -9,-12 -11,-20 C -13,-32 -10,-44 0,-44 Z";
/** @type {[number, number, string, string, number][]} */
const MARK_PETALS = [
  [36, 0.96, COLOR.background, "#1F4A3A", 0.3],
  [108, 0.96, "#E8823A", COLOR.background, 0.45],
  [180, 0.96, "#E0B266", COLOR.background, 0.45],
  [252, 0.92, "#D9C8B0", "#1F4A3A", 0.25],
  [324, 0.96, "#8FB89F", COLOR.background, 0.5],
];

// Same ranges app/fonts.js declares for these families' next/font/local
// calls (`declarations: [{ prop: "unicode-range", ... }]`) — literal, not
// imported: a FontFace() descriptor isn't under next/font/local's
// static-serialization constraint, but duplicating the exact values (rather
// than sharing a constant) matches how fonts.js already repeats this same
// latin range across its own calls, for a different but adjacent reason.
const HEBREW_RANGE =
  "U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F";
const LATIN_RANGE =
  "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";

// Exported for ReviewCardCanvas.jsx, which draws a second 1080×1920 card in
// the same type system. Named exports off this component rather than a shared
// utils module: there is exactly one other consumer, and the font/mark setup
// belongs to the story-card family, not to the app at large.
export async function loadFonts({ rubik = false } = {}) {
  // Each FontFace carries an explicit `unicodeRange` descriptor (3rd
  // constructor arg): without one it defaults to the full codespace, so BOTH
  // same-named faces would claim every character and which one wins for a
  // given glyph is unspecified. The weight range lets one variable file serve
  // every weight drawn below.
  await loadFaces([
    { name: "Frank Ruhl Libre", hebrew: frankRuhlLibreHebrewUrl, latin: frankRuhlLibreLatinUrl },
    { name: "Heebo", hebrew: heeboHebrewUrl, latin: heeboLatinUrl },
    // The site's face since 15/12/2026; only our own tagged story asks for it. A name of
    // its own: the page has a Hebrew-only face called rubik, which left Latin letters
    // (every @handle) in the system font.
    ...(rubik ? [{ name: "Story Rubik", hebrew: rubikHebrewUrl, latin: rubikLatinUrl }] : []),
  ]);
}

// A face stays in the document: another design, or another draw, does not add it again.
const facesInPage = new Set();

/** Loads faces for a canvas, each under a name of its own.
 * @param {{ name: string, hebrew: string, latin: string }[]} faces */
export async function loadFaces(faces) {
  const files = faces.flatMap(({ name, hebrew, latin }) => [[name, hebrew, HEBREW_RANGE], [name, latin, LATIN_RANGE]]);
  for (const [name, url, unicodeRange] of files) {
    if (facesInPage.has(`${name} ${url}`)) continue;
    try {
      const f = new FontFace(name, `url(${url})`, { unicodeRange, weight: "100 900" });
      await f.load();
      document.fonts.add(f);
      facesInPage.add(`${name} ${url}`);
    } catch {
      // fall back to system font if a local font file fails to load
    }
  }
}

// Resolves to null on failure, so one missing image never blocks the card.
export function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

// One fixed transformation, on Cloudinary's strict allowlist (MEH-4190,
// backend/app/data/cloudinary_allowed_transformations.json).
export const STORY_PHOTO_TRANSFORM = `f_auto,q_auto,w_${W},h_${PHOTO_H},c_fill,g_auto`;

export function storyPhotoSrc(url) {
  // g_auto: Cloudinary picks the crop around the subject, not the centre.
  return isCloudinaryUrl(url) ? url.replace("/upload/", `/upload/${STORY_PHOTO_TRANSFORM}/`) : url;
}

// Draws img over (x, y, w, h) like CSS object-fit: cover.
export function drawCover(ctx, img, x, y, w, h) {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s;
  const sh = h / s;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

export function wrapText(ctx, text, maxWidth) {
  const out = [];
  let line = "";
  for (const word of (text || "").split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      out.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out;
}

// Largest size from `max` down to `min` at which the name fits in two lines
// with no line wider than maxWidth; at `min` anything past line two is cut and
// the second line ends with «…». A single word too wide for the line is cut by
// characters as the last resort.
export function fitName(ctx, text, maxWidth, { max = 120, min = 76, face = `900 {size}px ${SERIF}` } = {}) {
  const font = (size) => face.replace("{size}", String(size));
  const fits = (l) => ctx.measureText(l).width <= maxWidth;
  for (let size = max; size >= min; size -= 4) {
    ctx.font = font(size);
    const lines = wrapText(ctx, text, maxWidth);
    if (lines.length <= 2 && lines.every(fits)) return { size, lines };
  }
  ctx.font = font(min);
  const all = wrapText(ctx, text, maxWidth);
  const lines = all.slice(0, 2);
  const cutChars = (line) => {
    let out = line;
    while (!fits(`${out}…`) && out.length > 1) out = out.slice(0, -1);
    return `${out.trimEnd()}…`;
  };
  if (lines[0] && !fits(lines[0])) lines[0] = cutChars(lines[0]);
  if (all.length > 2 || (lines[1] && !fits(lines[1]))) {
    let last = `${lines[1]}…`;
    while (!fits(last) && last.includes(" ")) {
      last = `${last.slice(0, last.lastIndexOf(" "))}…`;
    }
    lines[1] = fits(last) ? last : cutChars(lines[1]);
  }
  return { size: min, lines };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Draws the mark centred on (cx, cy), `size` px square. `petals`: the colours
// for another ground (the default is for brand green).
export function drawMark(ctx, cx, cy, size, petals = MARK_PETALS) {
  if (typeof Path2D === "undefined") return;
  const petal = new Path2D(MARK_PETAL_D);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(size / 120, size / 120);
  for (const [deg, alpha, fill, seed, seedAlpha] of petals) {
    ctx.save();
    ctx.rotate((deg * Math.PI) / 180);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = fill;
    ctx.fill(petal);
    ctx.globalAlpha = alpha * seedAlpha;
    ctx.fillStyle = seed;
    ctx.beginPath();
    ctx.ellipse(-3, -32, 2.5, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// Brand lockup centred on (cx, cy): wordmark with the mark at its start
// (right) side, as on the site header. Exported for ReviewCardCanvas.jsx so
// the two cards carry a byte-identical lockup (and one copy of MARK_PETALS).
export function drawLockup(ctx, cx, cy) {
  const size = 56;
  ctx.font = `700 ${size}px ${SERIF}`;
  const textW = ctx.measureText(BRAND_NAME).width;
  const markSize = size * 1.25;
  const gap = size * 0.3;
  const left = cx - (textW + gap + markSize) / 2;
  ctx.fillStyle = CREAM;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(BRAND_NAME, left, cy);
  drawMark(ctx, left + textW + gap + markSize / 2, cy, markSize);
  ctx.textBaseline = "alphabetic";
}

// Cream pill whose end (right) edge sits at `right`.
function drawLabel(ctx, text, right, cy) {
  const h = 68;
  ctx.font = `600 34px ${SANS}`;
  const w = ctx.measureText(text).width + 60;
  ctx.fillStyle = CREAM;
  roundRect(ctx, right - w, cy - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = GREEN;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, right - w / 2, cy + 2);
  ctx.textBaseline = "alphabetic";
}

/**
 * Draws the card. Returns false when there is no 2D context to draw into, so
 * the caller can leave the download disabled rather than hand the viewer a
 * blank JPEG. `getContext` returns null for real reasons — a lost context, a
 * canvas the browser refuses to back — and the old unguarded `ctx.direction`
 * turned that into an unhandled rejection inside the un-awaited draw promise.
 */
export async function drawCard(canvas, producer, strings) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  await loadFonts();
  const imageUrl = producer.images?.[0];
  const photo = imageUrl ? await loadImage(storyPhotoSrc(imageUrl)) : null;

  canvas.width = W;
  canvas.height = H;
  ctx.direction = "rtl";

  // Ground
  let g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, GREEN);
  g.addColorStop(1, GREEN_DEEP);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  if (photo) {
    drawCover(ctx, photo, 0, 0, W, PHOTO_H);
    // Top scrim keeps Instagram's header and the lockup readable on a light photo.
    g = ctx.createLinearGradient(0, 0, 0, 420);
    g.addColorStop(0, "rgba(20,40,32,0.55)");
    g.addColorStop(1, "rgba(20,40,32,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, 420);
    // Bottom fade into brand green, under the label/name/city block.
    g = ctx.createLinearGradient(0, 820, 0, PHOTO_H);
    g.addColorStop(0, "rgba(31,74,58,0)");
    g.addColorStop(0.55, "rgba(31,74,58,0.85)");
    g.addColorStop(1, GREEN_DEEP);
    ctx.fillStyle = g;
    ctx.fillRect(0, 820, W, H - 820);
  } else {
    // No photo: the mark, large, where the photo would be.
    drawMark(ctx, W / 2, 660, 420);
  }

  drawLockup(ctx, W / 2, 300);

  const right = W - SIDE;
  if (strings?.kicker) drawLabel(ctx, strings.kicker, right, 1060);

  ctx.textAlign = "right";
  ctx.fillStyle = "#FFFFFF";
  const name = fitName(ctx, producer.name || "", W - SIDE * 2);
  let y = 1130 + name.size;
  for (const line of name.lines) {
    ctx.fillText(line, right, y);
    y += name.size * 1.12;
  }

  // MEH-1297: cap at the first 2 categories (primary-first order) so a producer
  // with up to 3 categories can't overflow the line.
  const categories =
    producer.categories
      ?.slice(0, 2)
      .map((c) => c.name)
      .join(" · ") || "";
  const metaLine = [producer.city, categories].filter(Boolean).join("  ·  ");
  if (metaLine) {
    ctx.fillStyle = COLOR["green-50"];
    ctx.font = `400 44px ${SANS}`;
    ctx.fillText(metaLine, right, y + 12);
  }
  ctx.textAlign = "center";
  return true;
}

/**
 * @param {object}  props
 * @param {object}  props.producer   the business whose card is drawn
 * @param {"admin"|"owner"} [props.mode]
 *   `admin` (default) — the admin producers table: download, copy caption AND
 *   the Cloudinary upload, which POSTs /admin/producers/{id}/story-card.
 *   `owner` — the business owner's own dashboard (MEH-1428 "ערכת שיתוף"):
 *   share, download + copy caption. The upload button is NOT rendered, because
 *   that route is admin-only and the owner's token would get a 403; the
 *   story_card_url it writes is an admin-curated field. Owner-facing labels
 *   are feminine-singular and live under `story.canvas.owner.*`.
 * @param {(canvas: HTMLCanvasElement, producer: any, strings: { kicker: string }) => Promise<boolean>} [props.draw]
 *   another drawing in place of the card (the owner's picked design); keep it stable between renders
 * @param {import("react").ReactNode} [props.picker] shown over the picture
 * @param {(url: string) => void} [props.onUploaded] admin mode only
 * @param {() => void} [props.onClose] renders the X + wires Esc when present
 */
export default function StoryCardCanvas({ producer, mode = "admin", draw = drawCard, picker = null, onUploaded, onClose }) {
  const t = useTranslations("story.canvas");
  const tError = useTranslations("error");
  const isOwner = mode === "owner";
  // Owner-facing labels are feminine-singular and name the artefact
  // ("הורידי כרטיס סטורי"); the admin table keeps its terser existing copy.
  const downloadLabel = isOwner ? t("owner.download_story") : t("download");
  const copyLabel = isOwner ? t("owner.copy_caption") : t("copy_caption");
  const copiedLabel = isOwner ? t("owner.copied") : t("copied");
  const canvasRef = useRef(null);
  // The last drawing that ended, and of what: a new pick is «not ready» at once.
  const [done, setDone] = useState(/** @type {{ draw: Function, producer: any, ok: boolean } | null} */ (null));
  const [attempt, setAttempt] = useState(0);
  const current = done?.draw === draw && done.producer === producer ? done : null;
  const rendered = current?.ok === true;
  const failed = current?.ok === false;
  const [uploading, setUploading] = useState(false);
  const [uploadedUrl, setUploadedUrl] = useState(producer.story_card_url || null);
  const { copy, copied: captionCopied } = useCopied({ ms: 2500 });

  useEffect(() => {
    let live = true;
    // Drawn on a sheet of its own: a slow design must not land on a later pick.
    const sheet = document.createElement("canvas");
    draw(sheet, producer, { kicker: t("kicker") })
      .then((ok) => {
        const shown = canvasRef.current;
        const ctx = live && ok !== false ? shown?.getContext("2d") : null;
        if (shown && ctx) {
          shown.width = sheet.width;
          shown.height = sheet.height;
          ctx.drawImage(sheet, 0, 0);
        }
        if (live) setDone({ draw, producer, ok: Boolean(ctx) });
      })
      // A failed draw keeps the buttons disabled and offers another try.
      .catch(() => live && setDone({ draw, producer, ok: false }));
    return () => {
      live = false;
    };
  }, [producer, t, draw, attempt]);

  const retry = () => {
    setDone(null);
    setAttempt((n) => n + 1);
  };

  // MEH-1267: Esc closes the story panel (mirrors the kebab toggle). The panel
  // only mounts while open, so the listener is scoped to the open lifetime.
  useEffect(() => {
    if (!onClose) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const fileName = `${producer.slug || producer.id}-story-card`;
  // MEH-4821: on a phone the share sheet (Photos, Instagram), else a download.
  const download = () => {
    if (!canvasRef.current) return;
    saveCanvasImage(canvasRef.current, { filename: `${fileName}.jpg`, quality: STORY_JPEG_QUALITY });
  };

  const uploadToCloudinary = async () => {
    if (!canvasRef.current) return;
    setUploading(true);
    try {
      const dataUrl = canvasRef.current.toDataURL("image/jpeg", 0.92);
      const r = await api.post(`/admin/producers/${producer.id}/story-card`, {
        image_data: dataUrl,
      });
      setUploadedUrl(r.data.url);
      onUploaded?.(r.data.url);
    } catch (err) {
      showToast.error(detailToMessage(err.response?.data?.detail) || t("upload_error"));
    } finally {
      setUploading(false);
    }
  };

  const caption = `${t("caption_prefix")}\n${t("caption_from", { name: producer.name, city: producer.city || t("default_country") })}, ${
    producer.categories?.map((c) => c.name).join(", ") || ""
  }\n${producer.short_description || producer.description?.slice(0, 100) || ""}\n${t("caption_link", { url: `${SITE_HOST}/p/${producer.slug || ""}` })}${
    // Sapir 22/12/2026: the owner's caption tags Mehamakor; the admin card is our own post.
    isOwner ? `\n${t("owner.tag_line", { handle: INSTAGRAM_HANDLE })}` : ""
  }`;

  const copyCaption = () => {
    // MEH-1428: this had no rejection path at all — `navigator.clipboard` is
    // absent in an insecure context and some in-app WebViews, and a denied
    // write rejects, so the old form produced an unhandled rejection and a
    // button that silently did nothing. Same class as the null-context crash
    // fixed on the draw path above.
    copy(caption).then((ok) => {
      if (!ok) showToast.error(tError("generic"));
    });
  };

  return (
    <div className="mt-4 space-y-4">
      {/* MEH-1267: X sits at the logical-start top corner; kebab toggle unchanged. */}
      <div className="flex items-center gap-2">
        {onClose && (
          <Pressable
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="tap-area shrink-0 rounded-full p-1 text-muted hover:bg-background-alt hover:text-text transition"
          >
            <X size={18} aria-hidden="true" />
          </Pressable>
        )}
        <p className="text-sm font-semibold text-text inline-flex items-center gap-1"><Camera size={16} className="text-current" />{t("title")}</p>
      </div>

      {picker}

      {/* Canvas preview — scaled to fit.
          MEH-2511: the canvas carries its own 9:16 ratio with `height: auto`.
          It used to be `height: 100%` of an aspect-ratio box, and inside the
          admin row's <td> WebKit could not resolve that percentage — the
          canvas fell back to its intrinsic 1920px and showed stretched ×4 and
          clipped on iPhone. The wrapper keeps the ratio too, so the
          «מייצר...» overlay has a frame before the first draw. */}
      <div hidden={failed} className="relative bg-[#1f4a3a] rounded-md overflow-hidden" style={{ aspectRatio: "9/16", maxWidth: 270 }}>
        <canvas
          ref={canvasRef}
          style={{ width: "100%", height: "auto", aspectRatio: "9/16", display: "block" }}
        />
        {!rendered && !failed && (
          <div role="status" className="absolute inset-0 flex items-center justify-center bg-black/40 text-white text-xs">
            {t("generating")}
          </div>
        )}
      </div>

      {failed && <ListLoadError inline message={t("draw_error")} onRetry={retry} testId="story-card-error" />}

      {/* Actions */}
      <ActionRow>
        {/* MEH-1428: the Cloudinary upload is admin-only — POST
            /admin/producers/{id}/story-card sits behind require_admin, so in
            owner mode the button is not rendered at all (a disabled button
            would advertise an action she can never take). */}
        {isOwner ? (
          <Button
            onClick={() => sharePicture(canvasRef.current, { name: fileName, text: caption })}
            disabled={!rendered}
            data-testid="story-card-share"
            variant="primary" size="sm"
          >
            <ShareNetwork size={16} aria-hidden="true" />
            {t("owner.post.share")}
          </Button>
        ) : (
          <Button
            onClick={uploadToCloudinary}
            disabled={!rendered || uploading}
            data-testid="story-card-upload"
            variant="primary" size="sm"
          >
            {uploading ? t("uploading") : t("save_cloudinary")}
          </Button>
        )}
        <Button
          onClick={download}
          disabled={!rendered}
          data-testid="story-card-download"
          variant="outlined" size="sm"
        >
          <DownloadSimple size={16} aria-hidden="true" />
          {downloadLabel}
        </Button>
        <Button
          onClick={copyCaption}
          data-testid="story-card-copy-caption"
          variant="outlined" size="sm"
        >
          {captionCopied ? copiedLabel : copyLabel}
        </Button>
      </ActionRow>

      {/* The uploaded Cloudinary URL is an admin artifact — never surfaced to
          the owner, who has no upload path to produce it. */}
      {!isOwner && uploadedUrl && (
        <p className="text-xs text-primary [overflow-wrap:anywhere]" dir="ltr">{uploadedUrl}</p>
      )}

      {/* Caption preview */}
      <CaptionPreview dir="rtl" text={caption} data-testid="story-card-caption" />
    </div>
  );
}
