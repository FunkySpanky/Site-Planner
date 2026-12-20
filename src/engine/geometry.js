// Plane geometry in local metric coordinates.
// A point is { e, n }: meters east and north of the site origin.

/** Horizontal distance between two points, in meters. */
export function distanceM(a, b) {
  return Math.hypot(b.e - a.e, b.n - a.n);
}

/** Compass azimuth from a to b: 0 = north, 90 = east, in [0, 360). */
export function azimuthDeg(a, b) {
  const deg = (Math.atan2(b.e - a.e, b.n - a.n) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/** Smallest absolute difference between two angles, in [0, 180]. */
export function angleDiffDeg(aDeg, bDeg) {
  const d = Math.abs((((aDeg - bDeg) % 360) + 540) % 360 - 180);
  return d;
}

/** Ray-casting point-in-polygon test. polygon is an array of points (open or closed ring). */
export function pointInPolygon(p, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = a.n > p.n !== b.n > p.n;
    if (crosses && p.e < ((b.e - a.e) * (p.n - a.n)) / (b.n - a.n) + a.e) inside = !inside;
  }
  return inside;
}

/**
 * Intersection of segments p1-p2 and q1-q2.
 * Returns { t, u } where the hit is p1 + t*(p2-p1) = q1 + u*(q2-q1), both in [0, 1], or null.
 */
export function segmentIntersection(p1, p2, q1, q2) {
  const rE = p2.e - p1.e;
  const rN = p2.n - p1.n;
  const sE = q2.e - q1.e;
  const sN = q2.n - q1.n;
  const denom = rE * sN - rN * sE;
  if (Math.abs(denom) < 1e-12) return null; // parallel or degenerate
  const qpE = q1.e - p1.e;
  const qpN = q1.n - p1.n;
  const t = (qpE * sN - qpN * sE) / denom;
  const u = (qpE * rN - qpN * rE) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { t, u };
}

/** Axis-aligned bounding box of a list of points. */
export function boundsOf(points) {
  let minE = Infinity, minN = Infinity, maxE = -Infinity, maxN = -Infinity;
  for (const p of points) {
    if (p.e < minE) minE = p.e;
    if (p.e > maxE) maxE = p.e;
    if (p.n < minN) minN = p.n;
    if (p.n > maxN) maxN = p.n;
  }
  return { minE, minN, maxE, maxN };
}

/** True when the segment a-b's bounding box overlaps box. */
export function segmentTouchesBounds(a, b, box) {
  return !(
    Math.max(a.e, b.e) < box.minE ||
    Math.min(a.e, b.e) > box.maxE ||
    Math.max(a.n, b.n) < box.minN ||
    Math.min(a.n, b.n) > box.maxN
  );
}

/** Total length of a polyline, in meters. */
export function polylineLengthM(path) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += distanceM(path[i - 1], path[i]);
  return total;
}

/** Points along a polyline every spacingM (always includes the first and last point). */
export function samplePolyline(path, spacingM) {
  const out = [];
  if (path.length === 0) return out;
  out.push({ ...path[0] });
  let carryM = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1];
    const b = path[i];
    const segM = distanceM(a, b);
    let posM = spacingM - carryM;
    while (posM < segM) {
      const f = posM / segM;
      out.push({ e: a.e + (b.e - a.e) * f, n: a.n + (b.n - a.n) * f });
      posM += spacingM;
    }
    carryM = segM - (posM - spacingM);
  }
  const last = path[path.length - 1];
  const prev = out[out.length - 1];
  if (prev.e !== last.e || prev.n !== last.n) out.push({ ...last });
  return out;
}
