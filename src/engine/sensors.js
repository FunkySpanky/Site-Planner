// Sensor models and the beam each sensor covers.

/** Radar models. The model name is its range in meters. The user never edits these values. */
export const RADAR_MODELS = Object.freeze({
  SR150: { rangeM: 150, hFovDeg: 120, vFovDeg: 30 },
  SR250: { rangeM: 250, hFovDeg: 120, vFovDeg: 30 },
  SR500: { rangeM: 500, hFovDeg: 120, vFovDeg: 30 },
  SR1000: { rangeM: 1000, hFovDeg: 100, vFovDeg: 30 },
});

/** Project-wide settings. Values here are defaults the user can change. */
export const DEFAULT_SETTINGS = Object.freeze({
  targetHeightM: 1.7, // a standing person
  kFactor: 4 / 3,
  camerasPerAiServer: 10,
  tiltWarningHeightDiffM: 100,
});

/**
 * Turn a stored sensor into the beam the engine works with.
 *
 * Radar:  { id, type: 'radar', e, n, model, mountHeightM, azimuthDeg, tiltDeg? }
 * Camera: { id, type: 'camera', e, n, mountHeightM, azimuthDeg, panWidthDeg, rangeM,
 *           tiltDownLimitDeg?, tiltUpLimitDeg? }
 *
 * tiltDeg is degrees below the horizon (positive = aimed down).
 * Returns { id, type, e, n, mountHeightM, azimuthDeg, hFovDeg, rangeM, minElevDeg, maxElevDeg }
 * where elevation is degrees above the horizon (negative = below).
 */
export function beamOf(sensor) {
  const base = {
    id: sensor.id,
    type: sensor.type,
    e: sensor.e,
    n: sensor.n,
    mountHeightM: sensor.mountHeightM,
    azimuthDeg: sensor.azimuthDeg ?? 0,
  };
  if (sensor.type === 'radar') {
    const model = RADAR_MODELS[sensor.model];
    if (!model) throw new Error(`Unknown radar model: ${sensor.model}`);
    const centerElevDeg = -(sensor.tiltDeg ?? 0);
    return {
      ...base,
      hFovDeg: model.hFovDeg,
      rangeM: model.rangeM,
      minElevDeg: centerElevDeg - model.vFovDeg / 2,
      maxElevDeg: centerElevDeg + model.vFovDeg / 2,
    };
  }
  if (sensor.type === 'camera') {
    // PTZ parameters per lens are not documented yet; these are generic limits.
    return {
      ...base,
      hFovDeg: sensor.panWidthDeg ?? 360,
      rangeM: sensor.rangeM,
      minElevDeg: -(sensor.tiltDownLimitDeg ?? 90),
      maxElevDeg: sensor.tiltUpLimitDeg ?? 20,
    };
  }
  throw new Error(`Unknown sensor type: ${sensor.type}`);
}

/** AI servers needed for a number of cameras. */
export function aiServersNeeded(cameraCount, camerasPerAiServer = DEFAULT_SETTINGS.camerasPerAiServer) {
  return Math.ceil(cameraCount / camerasPerAiServer);
}

/**
 * Tilt that aims the beam center at a target point, in degrees below the horizon.
 * Heights are absolute (above sea level). Example: 22.31 m drop over 140.56 m gives 9.0 degrees.
 */
export function tiltToTargetDeg({ antennaHeightM, targetHeightM, horizontalDistanceM }) {
  return (Math.atan2(antennaHeightM - targetHeightM, horizontalDistanceM) * 180) / Math.PI;
}

/** True when the height difference is large enough that tilt should be considered. */
export function tiltRecommended(heightDiffM, thresholdM = DEFAULT_SETTINGS.tiltWarningHeightDiffM) {
  return Math.abs(heightDiffM) > thresholdM;
}
