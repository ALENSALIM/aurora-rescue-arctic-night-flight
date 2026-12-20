// render3d.js — raw WebGL renderer (no libraries): low-poly fjord, aurora
// ribbons, village, lighthouse, rescue rings, snow, and the ski-plane.
// Static world geometry is built once; the plane and rings draw per frame.

import { RUNWAY, VILLAGE, LIGHTHOUSE, RINGS, RING_RADIUS, fjordCenterX, makeRng, clamp, lerp } from './world.js';

// ---------- tiny matrix helpers (column-major, like WebGL expects) ----------
export function matPerspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
export function matMultiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
    for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
export function matLookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz) || 1; zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [
    xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1,
  ];
}
// Model matrix from position + yaw(heading) + pitch + roll, plane convention:
// heading 0 faces -z, pitch up positive, roll right positive.
export function matFromPose(x, y, z, heading, pitch, roll, scale = 1) {
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // R = Ry(-heading) * Rx(pitch) * Rz(-roll), worked out by hand.
  const m = [
    ch * cr - sh * sp * sr, sr * cp, -sh * cr - ch * sp * sr, 0,
    -ch * sr - sh * sp * cr, cr * cp, sh * sr - ch * sp * cr, 0,
    sh * cp, sp, ch * cp, 0,
    x, y, z, 1,
  ];
  for (let i = 0; i < 12; i++) m[i] *= scale;
  return m;
}

// ---------- mesh builder: flat-shaded triangles with vertex colour ----------
export class MeshBuilder {
  constructor() { this.data = []; }
  tri(a, b, c, color, glow = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const p of [a, b, c])
      this.data.push(p[0], p[1], p[2], nx, ny, nz, color[0], color[1], color[2], color[3] ?? 1, glow);
  }
  quad(a, b, c, d, color, glow = 0) { this.tri(a, b, c, color, glow); this.tri(a, c, d, color, glow); }
  // Axis-aligned or yaw-rotated box centred at (x,y,z).
  box(x, y, z, w, h, d, color, rotY = 0, glow = 0) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const v = [
      P(-hw, -hh, -hd), P(hw, -hh, -hd), P(hw, hh, -hd), P(-hw, hh, -hd),
      P(-hw, -hh, hd), P(hw, -hh, hd), P(hw, hh, hd), P(-hw, hh, hd),
    ];
    const faces = [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]];
    for (const f of faces) this.quad(v[f[0]], v[f[1]], v[f[2]], v[f[3]], color, glow);
  }
  // Gabled roof / tent prism: ridge along local z.
  prism(x, y, z, w, h, d, color, rotY = 0, glow = 0) {
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
    const hw = w / 2, hd = d / 2;
    const a = P(-hw, 0, -hd), b = P(hw, 0, -hd), e = P(hw, 0, hd), f = P(-hw, 0, hd);
    const r1 = P(0, h, -hd), r2 = P(0, h, hd);
    this.quad(a, r1, r2, f, color, glow);
    this.quad(r1, b, e, r2, color, glow);
    this.tri(b, a, r1, color, glow);
    this.tri(f, e, r2, color, glow);
  }
  cone(x, y, z, radius, h, color, seg = 7, glow = 0) {
    for (let i = 0; i < seg; i++) {
      const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
      this.tri(
        [x + Math.cos(a1) * radius, y, z + Math.sin(a1) * radius],
        [x + Math.cos(a2) * radius, y, z + Math.sin(a2) * radius],
        [x, y + h, z], color, glow);
    }
  }
  cylinder(x, y, z, rBottom, rTop, h, color, seg = 10, glow = 0) {
    for (let i = 0; i < seg; i++) {
      const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
      const c1 = Math.cos(a1), s1 = Math.sin(a1), c2 = Math.cos(a2), s2 = Math.sin(a2);
      this.quad(
        [x + c1 * rBottom, y, z + s1 * rBottom], [x + c2 * rBottom, y, z + s2 * rBottom],
        [x + c2 * rTop, y + h, z + s2 * rTop], [x + c1 * rTop, y + h, z + s1 * rTop], color, glow);
    }
  }
  // Torus in the local XY plane (facing +z), for the rescue rings.
  torus(radius, tube, color, glow = 1) {
    const seg = 36, tseg = 8;
    for (let i = 0; i < seg; i++) {
      const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
      for (let j = 0; j < tseg; j++) {
        const b1 = j / tseg * Math.PI * 2, b2 = (j + 1) / tseg * Math.PI * 2;
        const P = (a, b) => [
          (radius + tube * Math.cos(b)) * Math.cos(a),
          (radius + tube * Math.cos(b)) * Math.sin(a),
          tube * Math.sin(b),
        ];
        this.quad(P(a1, b1), P(a2, b1), P(a2, b2), P(a1, b2), color, glow);
      }
    }
  }
  disc(x, y, z, radius, color, glow = 1, seg = 24) {
    for (let i = 0; i < seg; i++) {
      const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
      this.tri([x, y, z],
        [x + Math.cos(a1) * radius, y + Math.sin(a1) * radius, z],
        [x + Math.cos(a2) * radius, y + Math.sin(a2) * radius, z], color, glow);
    }
  }
}

const VERT = `
attribute vec3 aPos; attribute vec3 aNorm; attribute vec4 aColor; attribute float aGlow;
uniform mat4 uMVP; uniform mat4 uModel;
varying vec4 vColor; varying vec3 vNorm; varying float vGlow; varying float vDepth;
void main() {
  vec4 world = uModel * vec4(aPos, 1.0);
  gl_Position = uMVP * vec4(aPos, 1.0);
  vNorm = mat3(uModel) * aNorm;
  vColor = aColor; vGlow = aGlow; vDepth = gl_Position.w;
}`;
const FRAG = `
precision mediump float;
varying vec4 vColor; varying vec3 vNorm; varying float vGlow; varying float vDepth;
uniform vec3 uFogColor; uniform float uFogDensity; uniform float uTime; uniform float uAdditive;
void main() {
  vec3 n = normalize(vNorm);
  vec3 moonDir = normalize(vec3(-0.45, 0.75, -0.35));
  float diff = max(dot(n, moonDir), 0.0);
  vec3 lit = vColor.rgb * (0.30 + 0.62 * diff) + vColor.rgb * vec3(0.10, 0.16, 0.26) * max(n.y, 0.0);
  vec3 col = mix(lit, vColor.rgb * 1.25, vGlow);
  float fog = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
  col = mix(col, uFogColor, clamp(fog, 0.0, 1.0) * (1.0 - vGlow * 0.55));
  col *= mix(1.0, vColor.a, uAdditive); // additive pass premultiplies by alpha
  gl_FragColor = vec4(col, vColor.a);
}`;
const AURORA_VERT = `
attribute vec3 aPos; attribute vec2 aUv;
uniform mat4 uMVP; uniform float uTime;
varying vec2 vUv; varying float vWave;
void main() {
  vec3 p = aPos;
  float w = sin(uTime * 0.35 + aUv.x * 14.0) * 26.0 + sin(uTime * 0.13 + aUv.x * 5.0) * 40.0;
  p.y += w * aUv.y; p.z += cos(uTime * 0.22 + aUv.x * 9.0) * 18.0 * aUv.y;
  vUv = aUv; vWave = 0.72 + 0.28 * sin(uTime * 0.6 + aUv.x * 22.0);
  gl_Position = uMVP * vec4(p, 1.0);
}`;
const AURORA_FRAG = `
precision mediump float;
varying vec2 vUv; varying float vWave;
uniform float uHueShift;
void main() {
  float rays = 0.55 + 0.45 * sin(vUv.x * 260.0 + sin(vUv.x * 40.0) * 3.0);
  float band = smoothstep(0.0, 0.35, vUv.y) * pow(1.0 - vUv.y, 1.6);
  vec3 green = vec3(0.16, 0.95, 0.45);
  vec3 violet = vec3(0.55, 0.30, 0.95);
  vec3 col = mix(green, violet, clamp(vUv.y * 1.15 + uHueShift, 0.0, 1.0));
  float a = band * rays * vWave * 0.95;
  gl_FragColor = vec4(col * a, a);
}`;
const POINT_VERT = `
attribute vec3 aPos; attribute float aSize; attribute vec4 aColor;
uniform mat4 uMVP; uniform float uPixelRatio;
varying vec4 vColor;
void main() {
  gl_Position = uMVP * vec4(aPos, 1.0);
  gl_PointSize = aSize * uPixelRatio * 320.0 / max(gl_Position.w, 1.0);
  vColor = aColor;
}`;
const POINT_FRAG = `
precision mediump float;
varying vec4 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.08, length(d)) * vColor.a;
  gl_FragColor = vec4(vColor.rgb, a);
}`;

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src); gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
    throw new Error('shader: ' + gl.getShaderInfoLog(sh));
  return sh;
}
function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw new Error('link: ' + gl.getProgramInfoLog(p));
  return p;
}

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.world = world;
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false });
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.gl = gl;
    this.prog = program(gl, VERT, FRAG);
    this.auroraProg = program(gl, AURORA_VERT, AURORA_FRAG);
    this.pointProg = program(gl, POINT_VERT, POINT_FRAG);
    this.staticMesh = this.upload(buildStaticWorld(world));
    this.planeMesh = this.upload(buildPlaneMesh());
    this.propMesh = this.upload(buildPropMesh());
    this.ringMeshes = [0, 1, 2].map(i => this.upload(ringMesh(i)));
    this.beaconMesh = this.upload(beaconMesh());
    this.crateMesh = this.upload(crateMesh());
    this.beamMesh = this.upload(beamMesh());
    this.auroraMeshes = [0, 1, 2].map(i => this.uploadAurora(i));
    this.starMesh = this.uploadPoints(starPoints(world.seed));
    this.snowMesh = this.uploadPoints(snowPoints(world.seed));
    this.time = 0;
  }
  upload(builder) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(builder.data), gl.STATIC_DRAW);
    return { buf, count: builder.data.length / 11 };
  }
  uploadAurora(band) {
    const gl = this.gl;
    const data = [];
    const seg = 90, yBase = 360 + band * 80, zBase = -1250 - band * 240;
    for (let i = 0; i < seg; i++) {
      const x1 = -2400 + i / seg * 4800, x2 = -2400 + (i + 1) / seg * 4800;
      const bend = x => Math.sin(x / 900 + band * 1.4) * 180;
      const quad = [
        [x1, yBase + bend(x1), zBase, i / seg, 0],
        [x2, yBase + bend(x2), zBase, (i + 1) / seg, 0],
        [x2, yBase + 310 + bend(x2), zBase - 120, (i + 1) / seg, 1],
        [x1, yBase + 310 + bend(x1), zBase - 120, i / seg, 1],
      ];
      for (const idx of [0, 1, 2, 0, 2, 3]) data.push(...quad[idx]);
    }
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return { buf, count: data.length / 5 };
  }
  uploadPoints(data) {
    const gl = this.gl;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    return { buf, count: data.length / 8, data: new Float32Array(data) };
  }
  drawMesh(mesh, viewProj, model, additive = false) {
    const gl = this.gl, p = this.prog;
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    const stride = 11 * 4;
    const loc = name => gl.getAttribLocation(p, name);
    const bind = (name, size, off) => {
      const l = loc(name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, stride, off * 4);
    };
    bind('aPos', 3, 0); bind('aNorm', 3, 3); bind('aColor', 4, 6); bind('aGlow', 1, 10);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uMVP'), false, matMultiply(viewProj, model));
    gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uModel'), false, model);
    gl.uniform3f(gl.getUniformLocation(p, 'uFogColor'), 0.05, 0.09, 0.19);
    gl.uniform1f(gl.getUniformLocation(p, 'uFogDensity'), 0.00042);
    gl.uniform1f(gl.getUniformLocation(p, 'uTime'), this.time);
    gl.uniform1f(gl.getUniformLocation(p, 'uAdditive'), additive ? 1 : 0);
    if (additive) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false); }
    else { gl.disable(gl.BLEND); gl.depthMask(true); }
    gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  drawAurora(viewProj) {
    const gl = this.gl, p = this.auroraProg;
    gl.useProgram(p);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    this.auroraMeshes.forEach((mesh, i) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
      const lp = gl.getAttribLocation(p, 'aPos'), lu = gl.getAttribLocation(p, 'aUv');
      gl.enableVertexAttribArray(lp); gl.enableVertexAttribArray(lu);
      gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 20, 0);
      gl.vertexAttribPointer(lu, 2, gl.FLOAT, false, 20, 12);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uMVP'), false, viewProj);
      gl.uniform1f(gl.getUniformLocation(p, 'uTime'), this.time + i * 7.3);
      gl.uniform1f(gl.getUniformLocation(p, 'uHueShift'), i * 0.22);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    });
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
  }
  drawPoints(mesh, viewProj, additive = true) {
    const gl = this.gl, p = this.pointProg;
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buf);
    const bind = (name, size, off) => {
      const l = gl.getAttribLocation(p, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, 32, off * 4);
    };
    bind('aPos', 3, 0); bind('aSize', 1, 3); bind('aColor', 4, 4);
    gl.uniformMatrix4fv(gl.getUniformLocation(p, 'uMVP'), false, viewProj);
    gl.uniform1f(gl.getUniformLocation(p, 'uPixelRatio'), this.canvas.height / 720);
    gl.enable(gl.BLEND);
    gl.blendFunc(additive ? gl.ONE : gl.SRC_ALPHA, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, mesh.count);
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  // state: {plane, ringsDone, crates:[{x,y,z,landed}], camera:{eye,target,up}, cockpit}
  render(state, dt) {
    this.time += dt;
    const gl = this.gl;
    const w = this.canvas.width, h = this.canvas.height;
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.016, 0.035, 0.10, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    const proj = matPerspective(1.12, w / h, 0.5, 5200);
    const view = matLookAt(state.camera.eye, state.camera.target, state.camera.up);
    const vp = matMultiply(proj, view);
    const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

    this.drawAurora(vp);
    this.drawPoints(this.starMesh, vp);
    gl.disable(gl.CULL_FACE);
    this.drawMesh(this.staticMesh, vp, identity);
    gl.enable(gl.CULL_FACE);

    // Rescue rings: next one pulses with a beacon column, done ones dim green.
    RINGS.forEach((r, i) => {
      const done = i < state.ringsDone;
      const isNext = i === state.ringsDone;
      const pulse = isNext ? 1 + Math.sin(this.time * 3.2) * 0.045 : 1;
      const yaw = ringYaw(i);
      const model = matFromPose(r.x, r.y, r.z, yaw, 0, 0, pulse);
      this.drawMesh(this.ringMeshes[done ? 2 : i % 2], vp, model, true);
      if (isNext) {
        const beam = matFromPose(r.x, 0, r.z, 0, 0, 0, 1);
        this.drawMesh(this.beaconMesh, vp, beam, true);
      }
    });

    // Lighthouse beam sweeping the ice.
    const sweep = this.time * 0.35;
    const beamModel = matFromPose(LIGHTHOUSE.x, 64, LIGHTHOUSE.z, sweep, -0.10, 0, 1);
    this.drawMesh(this.beamMesh, vp, beamModel, true);

    // Falling / landed supply crates.
    for (const crate of state.crates) {
      const m = matFromPose(crate.x, crate.y, crate.z, crate.spin || 0, 0, 0, 1);
      this.drawMesh(this.crateMesh, vp, m);
    }

    // The ski-plane (hidden in cockpit view, where the panel takes its place).
    const p = state.plane;
    if (!state.cockpit) {
      const model = matFromPose(p.x, p.y, p.z, p.heading, p.pitch, p.roll, 1);
      this.drawMesh(this.planeMesh, vp, model);
      const prop = matMultiply(model, matFromPose(0, 0.4, -6.4, 0, 0, p.propAngle, 1));
      gl.disable(gl.CULL_FACE);
      this.drawMesh(this.propMesh, vp, prop, true);
      gl.enable(gl.CULL_FACE);
    }

    // Falling snow around the camera.
    this.updateSnow(state.camera.eye, dt);
    this.drawPoints(this.snowMesh, vp, false);
  }
  updateSnow(eye, dt) {
    const d = this.snowMesh.data;
    for (let i = 0; i < d.length; i += 8) {
      d[i + 1] -= dt * (7 + (i % 5));
      d[i] += Math.sin(this.time * 1.3 + i) * dt * 2.2;
      // Wrap flakes into a box around the camera.
      for (const [off, span] of [[0, 260], [1, 170], [2, 260]]) {
        const rel = d[i + off] - eye[off === 2 ? 2 : off];
        if (rel > span / 2) d[i + off] -= span;
        if (rel < -span / 2) d[i + off] += span;
      }
      if (d[i + 1] < 1) d[i + 1] += 170;
    }
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.snowMesh.buf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);
  }
}

function ringYaw(i) {
  const prev = i === 0 ? { x: RUNWAY.x, z: RUNWAY.zNear } : RINGS[i - 1];
  const next = i === RINGS.length - 1 ? { x: RUNWAY.x, z: 300 } : RINGS[i + 1];
  return Math.atan2(next.x - prev.x, -(next.z - prev.z));
}
function ringMesh(kind) {
  const b = new MeshBuilder();
  const color = kind === 0 ? [1.0, 0.62, 0.10, 0.95]
    : kind === 1 ? [0.15, 0.85, 1.0, 0.95] : [0.25, 0.95, 0.45, 0.5];
  b.torus(RING_RADIUS, 1.15, color, 1);
  // Small marker lights around the gate.
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    b.box(Math.cos(a) * RING_RADIUS, Math.sin(a) * RING_RADIUS, 0, 1.7, 1.7, 1.7, [1, 1, 1, 1], 0, 1);
  }
  return b;
}
function beaconMesh() {
  const b = new MeshBuilder();
  b.cylinder(0, 0, 0, 2.0, 3.6, 320, [0.35, 0.8, 1.0, 0.05], 12, 1);
  return b;
}
function crateMesh() {
  const b = new MeshBuilder();
  b.box(0, 0, 0, 3.4, 3.4, 3.4, [0.85, 0.45, 0.12, 1]);
  b.box(0, 0, 0, 3.7, 0.7, 3.7, [0.95, 0.95, 0.9, 1]);
  b.cone(0, 2.2, 0, 4.6, 2.4, [1.0, 0.55, 0.15, 1], 8); // parachute canopy
  return b;
}
function beamMesh() {
  const b = new MeshBuilder();
  // Long translucent cone along -z from the lamp.
  const seg = 10, len = 520, r = 46;
  for (let i = 0; i < seg; i++) {
    const a1 = i / seg * Math.PI * 2, a2 = (i + 1) / seg * Math.PI * 2;
    b.tri([0, 0, 0],
      [Math.cos(a1) * r, Math.sin(a1) * r, -len],
      [Math.cos(a2) * r, Math.sin(a2) * r, -len],
      [1.0, 0.9, 0.55, 0.10], 1);
  }
  return b;
}
function starPoints(seed) {
  const rand = makeRng(seed * 17 + 3);
  const data = [];
  for (let i = 0; i < 900; i++) {
    const az = rand() * Math.PI * 2, el = 0.12 + rand() * 1.35, r = 3800;
    data.push(Math.cos(az) * Math.cos(el) * r, Math.sin(el) * r, Math.sin(az) * Math.cos(el) * r - 600,
      1.6 + rand() * 2.2, 0.85, 0.92, 1.0, 0.35 + rand() * 0.65);
  }
  return data;
}
function snowPoints(seed) {
  const rand = makeRng(seed * 23 + 5);
  const data = [];
  for (let i = 0; i < 1100; i++) {
    data.push((rand() - 0.5) * 260, rand() * 170, (rand() - 0.5) * 260,
      1.1 + rand() * 1.5, 0.92, 0.96, 1.0, 0.35 + rand() * 0.4);
  }
  return data;
}

// ---------- static world: terrain, ice, runway, village, forest, camps ----------
function buildStaticWorld(world) {
  const b = new MeshBuilder();
  const rand = makeRng(world.seed * 41 + 9);

  // Terrain grid with per-face colour: cracked ice, snow, rock, pine-dark slopes.
  const x0 = -2100, x1 = 2100, z0 = -2450, z1 = 1050, step = 34;
  for (let gz = z0; gz < z1; gz += step) {
    for (let gx = x0; gx < x1; gx += step) {
      const h = (x, z) => world.terrainHeight(x, z);
      const a = [gx, h(gx, gz), gz], c = [gx + step, h(gx + step, gz), gz];
      const d = [gx + step, h(gx + step, gz + step), gz + step], e = [gx, h(gx, gz + step), gz + step];
      const midH = (a[1] + c[1] + d[1] + e[1]) / 4;
      const slope = Math.max(Math.abs(a[1] - d[1]), Math.abs(c[1] - e[1])) / step;
      const n = world.noise(gx / 90, gz / 90);
      let color;
      if (midH <= 0.4 && gz < 260) {
        // Frozen fjord: deep blue ice with pale pressure cracks.
        const crack = Math.abs(world.noise(gx / 30, gz / 30) - 0.5) < 0.022;
        color = crack ? [0.42, 0.62, 0.82, 1] : [0.10 + n * 0.08, 0.24 + n * 0.10, 0.42 + n * 0.14, 1];
      } else if (slope > 0.85) {
        color = [0.23 + n * 0.10, 0.26 + n * 0.10, 0.34 + n * 0.12, 1]; // bare rock
      } else if (midH > 190) {
        color = [0.82, 0.88, 0.99, 1]; // high snowfields catch the moon
      } else {
        color = [0.58 + n * 0.16, 0.68 + n * 0.14, 0.88 + n * 0.10, 1]; // moonlit snow
      }
      b.quad(e, d, c, a, color);
    }
  }

  // Snow runway: packed strip, edge lights, threshold bars, windsock.
  const rw = RUNWAY;
  b.box(rw.x, rw.y + 0.25, (rw.zNear + rw.zFar) / 2, rw.width * 2, 0.5, rw.zNear - rw.zFar + 60,
    [0.80, 0.87, 0.98, 1], 0, 0.32);
  for (let z = rw.zFar - 20; z <= rw.zNear + 20; z += 34) {
    b.box(rw.x - rw.width - 3, rw.y + 1.4, z, 1.1, 2.2, 1.1, [1.0, 0.75, 0.25, 1], 0, 1);
    b.box(rw.x + rw.width + 3, rw.y + 1.4, z, 1.1, 2.2, 1.1, [1.0, 0.75, 0.25, 1], 0, 1);
  }
  for (let i = -2; i <= 2; i++)
    b.box(rw.x + i * 11, rw.y + 0.6, rw.zFar + 6, 5, 0.3, 16, [0.95, 0.97, 1.0, 1], 0, 0.35);
  // Centreline dashes guiding the eye home.
  for (let z = rw.zFar + 40; z < rw.zNear; z += 46)
    b.box(rw.x, rw.y + 0.55, z, 2.2, 0.25, 18, [1.0, 0.85, 0.4, 1], 0, 0.5);
  // Windsock pole + orange sock.
  b.cylinder(rw.x + rw.width + 16, rw.y, rw.zNear - 60, 0.35, 0.35, 17, [0.8, 0.85, 0.9, 1], 6);
  b.cone(rw.x + rw.width + 21, rw.y + 15.4, rw.zNear - 60, 1.7, 9, [1.0, 0.45, 0.1, 1], 7, 0.4);

  // Village: painted cabins, snow roofs, warm lit windows, church spire.
  const cabinPaint = [[0.62, 0.20, 0.16], [0.85, 0.55, 0.16], [0.18, 0.38, 0.52], [0.72, 0.66, 0.55], [0.30, 0.48, 0.34]];
  for (const house of world.houses) {
    const gy = world.terrainHeight(house.x, house.z);
    const paint = cabinPaint[Math.floor(rand() * cabinPaint.length)];
    const col = [paint[0] * house.tint, paint[1] * house.tint, paint[2] * house.tint, 1];
    b.box(house.x, gy + house.h / 2, house.z, house.w, house.h, house.d, col, house.rot);
    b.prism(house.x, gy + house.h, house.z, house.w + 2.5, house.h * 0.55, house.d + 2.5,
      [0.86, 0.91, 1.0, 1], house.rot);
    const c = Math.cos(house.rot), s = Math.sin(house.rot);
    for (const side of [1, -1]) {
      for (let i = 0; i < house.windows; i++) {
        const lx = (i / Math.max(1, house.windows - 1) - 0.5) * house.w * 0.62;
        const wx = house.x + lx * c + side * (house.d / 2 + 0.15) * s;
        const wz = house.z - lx * s + side * (house.d / 2 + 0.15) * c;
        b.box(wx, gy + house.h * 0.55, wz, 1.7, 2.1, 0.3, [1.0, 0.72, 0.30, 1], house.rot, 1);
      }
    }
  }
  // Church with a tall spire at the village heart.
  const chY = world.terrainHeight(VILLAGE.x, VILLAGE.z);
  b.box(VILLAGE.x, chY + 9, VILLAGE.z, 20, 18, 30, [0.90, 0.88, 0.82, 1]);
  b.prism(VILLAGE.x, chY + 18, VILLAGE.z, 23, 9, 33, [0.25, 0.30, 0.42, 1]);
  b.box(VILLAGE.x, chY + 26, VILLAGE.z - 10, 8, 20, 8, [0.90, 0.88, 0.82, 1]);
  b.cone(VILLAGE.x, chY + 36, VILLAGE.z - 10, 6.4, 17, [0.16, 0.22, 0.36, 1], 4);
  b.box(VILLAGE.x, chY + 12, VILLAGE.z - 15.2, 3.4, 7, 0.4, [1.0, 0.78, 0.38, 1], 0, 1);

  // Lighthouse on the point: red-white bands, glowing lamp room.
  const lhY = Math.max(0, world.terrainHeight(LIGHTHOUSE.x, LIGHTHOUSE.z));
  for (let i = 0; i < 5; i++)
    b.cylinder(LIGHTHOUSE.x, lhY + i * 11, LIGHTHOUSE.z, 7.5 - i * 0.7, 6.8 - i * 0.7, 11,
      i % 2 ? [0.82, 0.16, 0.14, 1] : [0.93, 0.94, 0.96, 1], 12);
  b.cylinder(LIGHTHOUSE.x, lhY + 55, LIGHTHOUSE.z, 4.6, 4.6, 7, [1.0, 0.85, 0.45, 1], 10, 1);
  b.cone(LIGHTHOUSE.x, lhY + 62, LIGHTHOUSE.z, 6.2, 7, [0.14, 0.16, 0.24, 1], 10);

  // Pine forest: dark green cones dusted with snow, brown trunks.
  for (const t of world.trees) {
    const s = t.s;
    b.cylinder(t.x, t.y, t.z, 0.5 * s, 0.4 * s, 3.2 * s, [0.30, 0.20, 0.13, 1], 5);
    b.cone(t.x, t.y + 2.4 * s, t.z, 4.4 * s, 10 * s, [0.07, 0.24, 0.18, 1], 7);
    b.cone(t.x, t.y + 7.5 * s, t.z, 3.0 * s, 7.5 * s, [0.10, 0.32, 0.23, 1], 7);
    b.cone(t.x, t.y + 12 * s, t.z, 1.7 * s, 4.6 * s, [0.75, 0.84, 0.95, 1], 7);
  }

  // Stranded camps on the ice: orange tents, sled, flare glow.
  for (const camp of world.camps) {
    const cy = Math.max(0, world.terrainHeight(camp.x, camp.z));
    b.prism(camp.x, cy + 0.2, camp.z, 11, 6, 14, [0.95, 0.42, 0.10, 1], rand() * 3);
    b.prism(camp.x + 13, cy + 0.2, camp.z + 5, 8, 4.5, 10, [0.85, 0.60, 0.14, 1], rand() * 3);
    b.box(camp.x - 11, cy + 1, camp.z + 6, 9, 1.2, 3, [0.45, 0.30, 0.18, 1], 0.6);
    b.box(camp.x + 4, cy + 2.6, camp.z - 9, 1.6, 5.2, 1.6, [1.0, 0.30, 0.12, 1], 0, 1);
    b.cylinder(camp.x + 4, cy, camp.z - 9, 6, 9, 26, [1.0, 0.42, 0.16, 0.10], 10, 1);
  }

  // Moon: bright disc with a soft halo, high over the fjord mouth.
  b.disc(-1500, 1250, -2600, 120, [0.95, 0.97, 1.0, 1], 1, 28);

  // Distant pressure ridges on the ice: jagged pale slabs.
  for (let i = 0; i < 130; i++) {
    const z = 160 - rand() * 2100;
    const x = fjordCenterX(z) + (rand() - 0.5) * 520;
    b.prism(x, 0, z, 8 + rand() * 26, 2 + rand() * 5, 5 + rand() * 9,
      [0.55, 0.72, 0.90, 1], rand() * Math.PI);
  }
  return b;
}

// ---------- the orange-and-white ski-plane (local space, nose toward -z) ----------
function buildPlaneMesh() {
  const b = new MeshBuilder();
  const orange = [0.96, 0.42, 0.08, 1], white = [0.94, 0.95, 0.97, 1];
  const dark = [0.10, 0.14, 0.22, 1], glass = [0.35, 0.65, 0.85, 1];
  // Fuselage: tapered boxes from tail to engine cowling.
  b.box(0, 0.3, 3.4, 1.7, 2.0, 5.5, white);
  b.box(0, 0.45, -0.6, 2.5, 2.7, 4.6, white);
  b.box(0, 0.35, -4.2, 2.3, 2.4, 3.2, orange);
  b.box(0, -0.55, -0.6, 2.56, 0.7, 4.7, orange);           // cheatline stripe
  b.box(0, 1.55, -1.5, 2.2, 1.15, 2.6, glass, 0, 0.25);    // cabin glass
  b.box(0, 1.95, -0.2, 2.3, 0.35, 3.4, white);             // cabin roof
  // High wing with orange tips and struts.
  b.box(0, 2.25, -1.1, 15.5, 0.32, 2.7, white);
  b.box(-7.1, 2.25, -1.1, 1.6, 0.36, 2.7, orange);
  b.box(7.1, 2.25, -1.1, 1.6, 0.36, 2.7, orange);
  b.box(-2.6, 1.15, -1.1, 0.22, 2.3, 0.22, dark);
  b.box(2.6, 1.15, -1.1, 0.22, 2.3, 0.22, dark);
  // Tail feathers.
  b.box(0, 1.5, 5.9, 6.4, 0.26, 1.9, orange);
  b.box(0, 2.5, 5.9, 0.26, 3.0, 2.1, orange);
  b.box(0, 3.9, 5.9, 0.3, 0.5, 2.1, white);
  // Skis on struts — she lands on snow and ice.
  for (const sx of [-1.9, 1.9]) {
    b.box(sx, -2.15, -0.8, 0.55, 0.28, 7.6, dark);
    b.box(sx, -1.95, -4.7, 0.55, 0.28, 1.3, orange);
    b.box(sx, -1.1, -2.4, 0.24, 1.9, 0.24, dark);
    b.box(sx, -1.1, 0.9, 0.24, 1.9, 0.24, dark);
  }
  b.box(0, -2.0, 5.6, 0.5, 0.24, 2.6, dark);
  // Navigation lights: red port, green starboard, white tail.
  b.box(-7.95, 2.25, -1.1, 0.4, 0.4, 0.4, [1, 0.15, 0.1, 1], 0, 1);
  b.box(7.95, 2.25, -1.1, 0.4, 0.4, 0.4, [0.15, 1, 0.35, 1], 0, 1);
  b.box(0, 1.6, 6.95, 0.35, 0.35, 0.35, [1, 1, 1, 1], 0, 1);
  // Exhaust + rescue hoist drum on the side.
  b.cylinder(1.35, -0.2, -3.4, 0.22, 0.22, 1.4, dark, 6);
  b.cylinder(-1.5, 0.2, 0.6, 0.55, 0.55, 0.5, orange, 8);
  return b;
}
function buildPropMesh() {
  const b = new MeshBuilder();
  // Translucent prop disc + two blades + spinner, spun by propAngle.
  b.disc(0, 0, 0, 3.1, [0.75, 0.82, 0.95, 0.16], 0.4, 24);
  b.box(0, 0, 0.12, 0.42, 6.0, 0.16, [0.12, 0.12, 0.16, 0.9], 0, 0.2);
  b.box(0, 2.75, 0.12, 0.46, 0.7, 0.18, [0.96, 0.42, 0.08, 1], 0, 0.3);
  b.box(0, -2.75, 0.12, 0.46, 0.7, 0.18, [0.96, 0.42, 0.08, 1], 0, 0.3);
  b.cone(0, 0, 0, 0.55, 1.0, [0.96, 0.42, 0.08, 1], 8);
  return b;
}
