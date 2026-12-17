// @ts-check
/**
 * Module:   render-qr-svg
 * Purpose:  Render a business QR code as an SVG string, loading the `qrcode`
 *           package only when a card actually shows the preview.
 * Touches:  nothing — returns a string; the caller puts it on the page.
 * Does NOT: decide the URL or the render options (lib/qr.js owns both).
 * Related:  components/producer/BusinessQrCard.jsx,
 *           app/[locale]/producer/dashboard/qr-card/page.js.
 * History:  MEH-3200 train 18 (shared by the two QR surfaces).
 */
import { QR_RENDER_OPTIONS } from "./qr";

/** Load the QR encoder only when a card needs its preview.
 * @param {string} url
 */
export async function renderQrSvg(url) {
  const { default: QRCode } = await import("qrcode");
  return QRCode.toString(url, { ...QR_RENDER_OPTIONS, type: "svg" });
}
