// Earth model: curvature with atmospheric refraction, and a local metric frame.

/** Mean Earth radius (IUGG), meters. */
export const EARTH_RADIUS_M = 6371008.8;

/** Standard refraction factor: radio waves bend so the Earth looks 4/3 larger. */
export const DEFAULT_K_FACTOR = 4 / 3;

/**
 * How far the Earth's surface bulges up into a straight line between two points,
 * at a point d1 meters from one end and d2 meters from the other.
 * Uses the effective radius k * R.
 */
export function curvatureBulgeM(d1M, d2M, kFactor = DEFAULT_K_FACTOR) {
  return (d1M * d2M) / (2 * kFactor * EARTH_RADIUS_M);
}

/** How far the surface drops below a level line after distanceM. */
export function curvatureDropM(distanceM, kFactor = DEFAULT_K_FACTOR) {
  return (distanceM * distanceM) / (2 * kFactor * EARTH_RADIUS_M);
}

/**
 * A local tangent-plane frame centered on a site. Converts WGS84 degrees to
 * meters east/north of the origin and back. Accurate to well under 1 m within
 * ~10 km of the origin, which covers any single site.
 */
export function createLocalFrame(originLatDeg, originLonDeg) {
  const degToRad = Math.PI / 180;
  const metersPerDegLat = EARTH_RADIUS_M * degToRad;
  const metersPerDegLon = EARTH_RADIUS_M * degToRad * Math.cos(originLatDeg * degToRad);
  return {
    originLatDeg,
    originLonDeg,
    toLocal(latDeg, lonDeg) {
      return {
        e: (lonDeg - originLonDeg) * metersPerDegLon,
        n: (latDeg - originLatDeg) * metersPerDegLat,
      };
    },
    toLatLon(eM, nM) {
      return {
        latDeg: originLatDeg + nM / metersPerDegLat,
        lonDeg: originLonDeg + eM / metersPerDegLon,
      };
    },
  };
}
