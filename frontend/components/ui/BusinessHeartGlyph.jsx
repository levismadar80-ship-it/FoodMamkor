// @ts-check
/**
 * Purpose: The heart drawing (outline or filled) shared by the favourite buttons.
 */
import { BUSINESS_ACTION_ICON, BUSINESS_ACTION_SIZE } from "./overlay-icon-button";

const HEART_PATH = "M12 20.2 4.5 12.8a4.6 4.6 0 0 1 6.5-6.5l1 1 1-1a4.6 4.6 0 0 1 6.5 6.5L12 20.2Z";

/** A single brand-green stroke. Saved state fills the same shape. */
export default function BusinessHeartGlyph({ filled, testId = undefined }) {
  return (
    <svg aria-hidden="true" width={BUSINESS_ACTION_SIZE} height={BUSINESS_ACTION_SIZE} viewBox="0 0 24 24"
      className={BUSINESS_ACTION_ICON} data-testid={testId}>
      <path d={HEART_PATH} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.15"
        strokeLinejoin="round" strokeLinecap="round" data-ink="" />
    </svg>
  );
}
