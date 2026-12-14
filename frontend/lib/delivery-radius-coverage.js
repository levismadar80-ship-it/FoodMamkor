// @ts-check
/**
 * A read-only radius preview. This does not decide eligibility to order:
 * the shipping API still uses the published city rules. No network, storage,
 * device access, address strings, or business locations are read here.
 */

/** @typedef {{ lat: number, lon: number, accuracyMeters: number | null }} CoveragePoint */
/** @typedef {{ state: "inside" | "outside" | "edge" | "unknown", distanceMeters: number | null }} RadiusVerdict */

const EARTH_RADIUS_METERS = 6_371_008.8;
const RAD = Math.PI / 180;
const EDGE_METERS = 40;
export const PILOT_MIN_RADIUS_METERS = 250;
export const PILOT_MAX_RADIUS_METERS = 50_000;

/** @param {CoveragePoint | null | undefined} point */
function validCoordinates(point) {
  return point != null && Number.isFinite(point.lat) && Number.isFinite(point.lon) &&
    Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180;
}

/** @param {number | null} accuracy @returns {accuracy is number} */
function knownAccuracy(accuracy) {
  return typeof accuracy === "number" && Number.isFinite(accuracy) && accuracy > 0;
}

/**
 * Points have an uncertainty in meters (the caller must not turn a city
 * centroid or a missing browser accuracy into an exact address). The margin
 * protects both endpoints and wide/uncertain borders; exact equality stays
 * under review. Distance is straight-line, never a driving route or ETA.
 * @param {CoveragePoint | null | undefined} anchor
 * @param {CoveragePoint | null | undefined} target
 * @param {number} radiusMeters
 * @returns {RadiusVerdict}
 */
export function radiusCoverage(anchor, target, radiusMeters) {
  if (!anchor || !target || !validCoordinates(anchor) || !validCoordinates(target) ||
      !Number.isFinite(radiusMeters) || radiusMeters < PILOT_MIN_RADIUS_METERS ||
      radiusMeters > PILOT_MAX_RADIUS_METERS) {
    return { state: "unknown", distanceMeters: null };
  }
  const dLat = (target.lat - anchor.lat) * RAD;
  const dLon = (target.lon - anchor.lon) * RAD;
  const hav = Math.sin(dLat / 2) ** 2 +
    Math.cos(anchor.lat * RAD) * Math.cos(target.lat * RAD) * Math.sin(dLon / 2) ** 2;
  const distanceMeters = 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.max(0, Math.min(1, hav))));
  if (!knownAccuracy(anchor.accuracyMeters) || !knownAccuracy(target.accuracyMeters)) {
    return { state: "unknown", distanceMeters };
  }
  const margin = EDGE_METERS + anchor.accuracyMeters + target.accuracyMeters;
  if (distanceMeters + margin < radiusMeters) return { state: "inside", distanceMeters };
  if (distanceMeters - margin > radiusMeters) return { state: "outside", distanceMeters };
  return { state: "edge", distanceMeters };
}
