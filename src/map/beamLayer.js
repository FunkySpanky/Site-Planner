// 3D radar beams: a translucent wedge per radar, from the model's horizontal beam,
// vertical beam and range. Display only; beams are not editable in 3D.
//
// A MapLibre custom layer with a tiny WebGL program. Geometry is built in Web Mercator
// world units (0..1) with altitude, so it sits at the sensor's real height over the terrain.

import { RADAR_MODELS } from '../engine/sensors.js';
import { groundAt } from '../coverage.js';

const VERT = `#version 300 es
uniform mat4 u_matrix;
in vec3 a_pos;
void main() { gl_Position = u_matrix * vec4(a_pos, 1.0); }`;

const FRAG = `#version 300 es
precision mediump float;
uniform vec4 u_color;
out vec4 fragColor;
void main() { fragColor = u_color; }`;

const AZ_STEPS = 32;
const EL_STEPS = 6;

export function createBeamLayer(maplibregl) {
  let map, gl, program, buffer, aPos, uMatrix, uColor;
  let meshes = []; // [{ color: [r,g,b], tris: Float32Array, lines: Float32Array }]
  let sensors = [];
  let visible = false;
  let focusId = null; // only the selected radar's beam is drawn (none when no radar is selected)

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function point(center, azRad, elRad, distM, baseAltM) {
    const horizM = Math.cos(elRad) * distM;
    const upM = Math.sin(elRad) * distM;
    const mPerDegLat = 111195;
    const lng = center[0] + (Math.sin(azRad) * horizM) / (mPerDegLat * Math.cos((center[1] * Math.PI) / 180));
    const lat = center[1] + (Math.cos(azRad) * horizM) / mPerDegLat;
    const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], baseAltM + upM);
    return [mc.x, mc.y, mc.z];
  }

  function buildMesh(s) {
    const model = RADAR_MODELS[s.model];
    if (!model) return null;
    // Our own terrain grid first (always loaded around sensors), then the map's rendered terrain.
    const groundM = groundAt({ lng: s.lon, lat: s.lat }) ?? map.queryTerrainElevation?.([s.lon, s.lat]);
    if (groundM == null) return null;
    const apexAlt = groundM + s.mountHeightM;
    const center = [s.lon, s.lat];
    const az0 = ((s.azimuthDeg ?? 0) - model.hFovDeg / 2) * (Math.PI / 180);
    const azSpan = model.hFovDeg * (Math.PI / 180);
    const el0 = (-(s.tiltDeg ?? 0) - model.vFovDeg / 2) * (Math.PI / 180);
    const elSpan = model.vFovDeg * (Math.PI / 180);
    const R = model.rangeM;
    const apex = point(center, 0, 0, 0, apexAlt);
    const at = (a, e) => point(center, az0 + azSpan * a, el0 + elSpan * e, R, apexAlt);

    const tris = [];
    const lines = [];
    const tri = (p, q, r) => tris.push(...p, ...q, ...r);
    const line = (p, q) => lines.push(...p, ...q);

    // Far surface (spherical patch at full range).
    for (let a = 0; a < AZ_STEPS; a++) {
      for (let e = 0; e < EL_STEPS; e++) {
        const p00 = at(a / AZ_STEPS, e / EL_STEPS);
        const p10 = at((a + 1) / AZ_STEPS, e / EL_STEPS);
        const p01 = at(a / AZ_STEPS, (e + 1) / EL_STEPS);
        const p11 = at((a + 1) / AZ_STEPS, (e + 1) / EL_STEPS);
        tri(p00, p10, p11);
        tri(p00, p11, p01);
      }
    }
    // Top and bottom fans, and the two side walls.
    for (let a = 0; a < AZ_STEPS; a++) {
      tri(apex, at(a / AZ_STEPS, 1), at((a + 1) / AZ_STEPS, 1));
      tri(apex, at(a / AZ_STEPS, 0), at((a + 1) / AZ_STEPS, 0));
      line(at(a / AZ_STEPS, 0), at((a + 1) / AZ_STEPS, 0));
      line(at(a / AZ_STEPS, 1), at((a + 1) / AZ_STEPS, 1));
    }
    for (let e = 0; e < EL_STEPS; e++) {
      tri(apex, at(0, e / EL_STEPS), at(0, (e + 1) / EL_STEPS));
      tri(apex, at(1, e / EL_STEPS), at(1, (e + 1) / EL_STEPS));
    }
    for (const [a, e] of [[0, 0], [0, 1], [1, 0], [1, 1]]) line(apex, at(a, e));
    line(at(0, 0), at(0, 1));
    line(at(1, 0), at(1, 1));

    const v = parseInt(s.color.slice(1), 16);
    return { color: [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255], tris: new Float32Array(tris), lines: new Float32Array(lines) };
  }

  function rebuild() {
    if (!map) return;
    meshes = visible ? sensors.filter((s) => s.type === 'radar' && s.id === focusId).map(buildMesh).filter(Boolean) : [];
    map.triggerRepaint();
  }

  const layer = {
    id: 'radar-beams',
    type: 'custom',
    renderingMode: '3d',
    onAdd(m, glContext) {
      map = m;
      gl = glContext;
      program = gl.createProgram();
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(program);
      aPos = gl.getAttribLocation(program, 'a_pos');
      uMatrix = gl.getUniformLocation(program, 'u_matrix');
      uColor = gl.getUniformLocation(program, 'u_color');
      buffer = gl.createBuffer();
      // Terrain heights arrive with tiles; rebuild once they have.
      map.on('idle', () => { if (visible && meshes.length < sensors.filter((x) => x.type === 'radar' && x.id === focusId).length) rebuild(); });
    },
    render(glContext, args) {
      if (!meshes.length) return;
      const matrix = args.defaultProjectionData?.mainMatrix ?? args.modelViewProjectionMatrix;
      gl.useProgram(program);
      gl.uniformMatrix4fv(uMatrix, false, matrix);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.CULL_FACE);
      for (const m of meshes) {
        gl.uniform4f(uColor, m.color[0], m.color[1], m.color[2], 0.14);
        gl.bufferData(gl.ARRAY_BUFFER, m.tris, gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, m.tris.length / 3);
        gl.uniform4f(uColor, m.color[0], m.color[1], m.color[2], 0.75);
        gl.bufferData(gl.ARRAY_BUFFER, m.lines, gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.LINES, 0, m.lines.length / 3);
      }
      gl.depthMask(true);
    },
  };

  return {
    layer,
    setSensors(list, focus = null) { sensors = list; focusId = sensors.some((s) => s.id === focus && s.type === 'radar') ? focus : null; rebuild(); },
    setVisible(v) { visible = v; rebuild(); },
    refresh: rebuild,
    get meshCount() { return meshes.length; },
  };
}
