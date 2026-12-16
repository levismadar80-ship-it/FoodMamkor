// @ts-check
import { QR_RENDER_OPTIONS } from "./qr";

/** Load the QR encoder only when a card needs its preview.
 * @param {string} url
 */
export async function renderQrSvg(url) {
  const { default: QRCode } = await import("qrcode");
  return QRCode.toString(url, { ...QR_RENDER_OPTIONS, type: "svg" });
}
