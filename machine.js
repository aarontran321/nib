import * as T from '/three.js';

// Shop dimensions are in mm; the assembled rig is scaled to SI metres.
// Every surface stays inside the capsules the planner checks: turret 95 mm
// from the yaw axis, upper link 50 mm and forearm 40 mm from their centre
// lines, and the tool 25 mm from the vertical axis below the wrist.
export function makeMachine(scene) {
  const physical = o => new T.MeshPhysicalMaterial(o);
  const shell = physical({color:0xf3f1ec, roughness:.36, clearcoat:.55, clearcoatRoughness:.24, specularIntensity:.7});
  const graphite = physical({color:0x2c2e31, roughness:.5, metalness:.2, clearcoat:.3, clearcoatRoughness:.42});
  const plinth = physical({color:0x232527, roughness:.62, metalness:.1});
  const barrel = physical({color:0x303236, roughness:.34, metalness:.3, clearcoat:.6, clearcoatRoughness:.2});
  const accent = physical({color:0xe2673a, roughness:.4, clearcoat:.4, clearcoatRoughness:.3});
  const seam = physical({color:0x8e8a84, roughness:.5});
  const signal = physical({color:0x9fa3a7, roughness:.3, metalness:.5});
  const finishName = new Map([[shell, 'shell'], [graphite, 'graphite'], [plinth, 'plinth'], [barrel, 'barrel'],
    [accent, 'accent'], [seam, 'seam'], [signal, 'signal']]);

  const parts = [];
  function pivot(parent, name, x = 0) {
    const p = new T.Group();
    p.name = name;
    p.position.x = x;
    parent.add(p);
    parts.push(p);
    return p;
  }
  const base = pivot(scene, 'Mount');
  base.scale.setScalar(.001);
  const turret = pivot(base, 'Yaw');
  const upper = pivot(turret, 'Shoulder');
  upper.position.z = 190;
  const fore = pivot(upper, 'Elbow', 400);
  const holder = pivot(fore, 'Chuck', 360);
  const pen = pivot(holder, 'Stylus');

  function add(p, geometry, material) {
    const mesh = new T.Mesh(geometry, material);
    p.add(mesh);
    return mesh;
  }

  // ---- Turned parts: rounded lathe profiles about Y (joint axes) or Z (tool).
  function arc(points, cx, cy, r, a0, a1, n = 8) {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n;
      points.push(new T.Vector2(Math.max(0, cx + r * Math.cos(a)), cy + r * Math.sin(a)));
    }
  }
  function drumProfile(r, lo, hi, f) {
    const q = [new T.Vector2(0, lo)];
    arc(q, r - f, lo + f, f, -Math.PI / 2, 0);
    arc(q, r - f, hi - f, f, 0, Math.PI / 2);
    q.push(new T.Vector2(0, hi));
    return q;
  }
  function lathe(p, points, mat, axis = 'z', sides = 72, z = 0) {
    const g = new T.LatheGeometry(points, sides);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    g.translate(0, 0, z);
    return add(p, g, mat);
  }
  // A drum on the Y axis, centred on the pivot, |y| <= half.
  const axle = (p, r, half, f, mat, x = 0) =>
    lathe(p, drumProfile(r, -half, half, f), mat, 'y', 72).position.x = x;

  // ---- Sculpted shells: signed distance fields meshed with surface nets.
  const smin = (a, b, k) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k / 4;
  };
  const smax = (a, b, k) => -smin(-a, -b, k);
  // Tapered stadium on +x: radius r1 at x=0, r2 at x=h.
  function taper(x, z, r1, r2, h) {
    z = Math.abs(z);
    const b = (r1 - r2) / h, a = Math.sqrt(1 - b * b), k = -b * z + a * x;
    if (k < 0) return Math.hypot(x, z) - r1;
    if (k > a * h) return Math.hypot(x - h, z) - r2;
    return a * z + b * x - r1;
  }
  // Extrude a 2D field along y to half-width w with a round edge of radius f.
  function slab(d2, y, w, f) {
    const u = d2 + f, v = Math.abs(y) - w + f;
    return Math.min(Math.max(u, v), 0) + Math.hypot(Math.max(u, 0), Math.max(v, 0)) - f;
  }
  // Fork slot open towards +x, half-width g, rounded crotch at x = x0.
  const slot = (x, y, x0, g) => (x < x0 ? Math.hypot(x - x0, y) : Math.abs(y)) - g;
  // The next link only ever folds downwards, so a bridge closes the fork top
  // up to xb and the joint reads as one shell from above.
  const fork = (x, y, z, x0, g, xb, zb) => Math.max(slot(x, y, x0, g), -Math.max(zb - z, x - xb));
  // Rounded rectangle centred at (cx, cy) with half sizes (w, h).
  function box(px, py, cx, cy, w, h, r) {
    const u = Math.abs(px - cx) - w + r, v = Math.abs(py - cy) - h + r;
    return Math.min(Math.max(u, v), 0) + Math.hypot(Math.max(u, 0), Math.max(v, 0)) - r;
  }

  function sculpt(p, field, lo, hi, step, mat) {
    const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / step) + 1);
    const [nx, ny, nz] = n, at = (i, j, k) => i + nx * (j + ny * k);
    const values = new Float32Array(nx * ny * nz);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
      values[at(i, j, k)] = field(lo[0] + i * step, lo[1] + j * step, lo[2] + k * step);
    const cell = new Int32Array(nx * ny * nz).fill(-1), pos = [];
    const corners = [[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]];
    const edges = [[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];
    const v = new Float64Array(8);
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let mask = 0;
      for (let c = 0; c < 8; c++) {
        v[c] = values[at(i + corners[c][0], j + corners[c][1], k + corners[c][2])];
        if (v[c] < 0) mask |= 1 << c;
      }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, m = 0;
      for (const [a, b] of edges) {
        if ((v[a] < 0) === (v[b] < 0)) continue;
        const t = v[a] / (v[a] - v[b]);
        sx += corners[a][0] + t * (corners[b][0] - corners[a][0]);
        sy += corners[a][1] + t * (corners[b][1] - corners[a][1]);
        sz += corners[a][2] + t * (corners[b][2] - corners[a][2]);
        m++;
      }
      let x = lo[0] + (i + sx / m) * step, y = lo[1] + (j + sy / m) * step, z = lo[2] + (k + sz / m) * step;
      // Project onto the exact surface so fillets stay crisp at coarse steps.
      for (let it = 0; it < 2; it++) {
        const e = step * .25, d = field(x, y, z);
        const gx = field(x + e, y, z) - field(x - e, y, z);
        const gy = field(x, y + e, z) - field(x, y - e, z);
        const gz = field(x, y, z + e) - field(x, y, z - e);
        const g2 = (gx * gx + gy * gy + gz * gz) / (4 * e * e);
        if (g2 < 1e-6) break;
        const s = d / g2 / (2 * e);
        x -= s * gx; y -= s * gy; z -= s * gz;
      }
      cell[at(i, j, k)] = pos.length / 3;
      pos.push(x, y, z);
    }
    const index = [];
    const quad = (a, b, c, d, flip) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      if (flip) index.push(a, c, b, a, d, c); else index.push(a, b, c, a, c, d);
    };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const inside = values[at(i, j, k)] < 0;
      if (inside !== (values[at(i + 1, j, k)] < 0))
        quad(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j, k)], cell[at(i, j - 1, k)], !inside);
      if (inside !== (values[at(i, j + 1, k)] < 0))
        quad(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k)], cell[at(i, j, k - 1)], !inside);
      if (inside !== (values[at(i, j, k + 1)] < 0))
        quad(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i, j, k)], cell[at(i - 1, j, k)], !inside);
    }
    const normals = new Float32Array(pos.length), e = step * .3;
    for (let q = 0; q < pos.length; q += 3) {
      const [x, y, z] = [pos[q], pos[q + 1], pos[q + 2]];
      const gx = field(x + e, y, z) - field(x - e, y, z);
      const gy = field(x, y + e, z) - field(x, y - e, z);
      const gz = field(x, y, z + e) - field(x, y, z - e);
      const l = Math.hypot(gx, gy, gz) || 1;
      normals[q] = gx / l; normals[q + 1] = gy / l; normals[q + 2] = gz / l;
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new T.BufferAttribute(normals, 3));
    g.setIndex(index);
    return add(p, g, mat);
  }

  // ---- Base: a dark weighted plinth; the turret floats on a thin bearing gap.
  lathe(base, drumProfile(86, 0, 10, 3.5), plinth);
  lathe(base, drumProfile(70, 9, 13.2, .6), graphite);

  // ---- Turret: a flared column that rises into a two-tine shoulder cradle.
  const GAP = 35.5;
  sculpt(turret, (x, y, z) => {
    const rho = Math.hypot(x, y);
    const col = smin(box(rho, z, 0, 77, 58, 64, 12), box(rho, z, 0, 18, 76, 5, 4.5), 30);
    const tine = slab(taper(z - 96, x, 23, 43, 94), Math.abs(y) - 43, 7.5, 5.5);
    let d = smin(col, tine, 7);
    // Swing clearance for the upper link between the tines.
    const swing = Math.max(Math.abs(y) - GAP,
      Math.min(Math.hypot(x, z - 190) - 42, 152 - .42 * Math.max(x, 0) - z));
    d = smax(d, -swing, 4);
    return Math.max(d, 13.4 - z);
  }, [-80, -80, 12.5], [80, 80, 236], 2, shell);
  for (const s of [-1, 1]) {
    const ring = lathe(turret, [new T.Vector2(23.4, 0), new T.Vector2(23.4, .35), new T.Vector2(23, .7),
      new T.Vector2(22.2, .7), new T.Vector2(21.8, .35), new T.Vector2(21.8, 0)], seam, 'y', 72);
    ring.position.set(0, s * 50.3, 190);
    ring.rotation.x = s > 0 ? 0 : Math.PI;
  }

  // ---- Upper link: one tapered shell; it forks around the elbow drive.
  axle(upper, 37, 33.5, 4, graphite);
  sculpt(upper, (x, y, z) => {
    const d = slab(taper(x, z, 34, 30, 400), y, 32, 11);
    // The slot runs back far enough for the full 159° MuJoCo elbow range.
    return smax(d, -fork(x, y, z, 240, 20.5, 371, 15), 3);
  }, [-38, -34, -38], [434, 34, 38], 2, shell);

  // ---- Forearm: slimmer shell, same language, forked around the wrist.
  axle(fore, 28, 19.5, 3.5, graphite);
  sculpt(fore, (x, y, z) => {
    const d = slab(taper(x, z, 26, 21, 360), y, 18, 8);
    // The wrist is closed on top: only the drive's own circle and the space
    // the hanging tool can sweep are open.
    const open = Math.max(slot(x, y, 334, 10.5), Math.min(z - 11, Math.hypot(x - 360, z) - 16.5));
    return smax(d, -open, 2.4);
  }, [-30, -20, -30], [383, 20, 30], 1.6, shell);

  // ---- Wrist and tool: a slim neck holds a sliding graphite stylus.
  axle(holder, 15, 10, 2.5, graphite);
  lathe(holder, [new T.Vector2(0, -1), new T.Vector2(9.6, -1), new T.Vector2(9.6, -34),
    new T.Vector2(9.2, -38.5), new T.Vector2(0, -38.5)].reverse(), shell, 'z', 64);
  lathe(holder, drumProfile(9.3, -40.5, -38.5, .4), accent, 'z', 64);
  // Stylus, tip at local z=0.
  const nib = [new T.Vector2(0, 0)];
  arc(nib, 0, 1.4, 1.4, -Math.PI / 2, 0, 6);
  nib.push(new T.Vector2(1.4, 4.5), new T.Vector2(0, 4.5));
  lathe(pen, nib, graphite, 'z', 24);
  const cone = [new T.Vector2(0, 3.5), new T.Vector2(1.9, 3.5)];
  for (let i = 1; i <= 12; i++) {
    const t = i / 12;
    cone.push(new T.Vector2(1.9 + 4.6 * Math.sin(t * Math.PI / 2) ** 1.4, 3.5 + 19 * t));
  }
  cone.push(new T.Vector2(0, 22.5));
  lathe(pen, cone, shell, 'z', 48);
  lathe(pen, drumProfile(6.55, 22.5, 24.3, .3), signal, 'z', 48);
  lathe(pen, drumProfile(6.5, 24.3, 100, .6), barrel, 'z', 48);

  // Batch each rigid part by finish to keep draw calls and shadow passes low.
  // Each part gets its own copy of every finish so it can be lit on its own
  // (hover / grab) without a new shader program or draw call.
  const touch = [], finish = new Map(), rig = [];
  for (const part of parts) {
    const kept = [];
    rig.push({name: part.name, position: part.position.clone(), scale: part.scale.clone(), meshes: kept});
    const batches = new Map();
    for (const m of [...part.children]) {
      if (!m.isMesh) continue;
      m.updateMatrix();
      const geo = m.geometry.applyMatrix4(m.matrix);
      const batch = batches.get(m.material) || {positions: [], normals: [], indices: []};
      const offset = batch.positions.length / 3;
      for (const x of geo.attributes.position.array) batch.positions.push(x);
      for (const x of geo.attributes.normal.array) batch.normals.push(x);
      for (const i of geo.index.array) batch.indices.push(i + offset);
      batches.set(m.material, batch);
      part.remove(m);
      geo.dispose();
    }
    const rim = {value: new T.Color(0, 0, 0)};
    touch.push({name: part.name, rim, level: 0});
    for (const [mat, batch] of batches) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(batch.positions, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(batch.normals, 3));
      g.setIndex(batch.indices);
      const own = mat.clone();
      own.userData.rim = rim;
      own.onBeforeCompile = touchShader;
      finish.set(part.name + ':' + mat.uuid, own);
      const mesh = add(part, g, own);
      mesh.castShadow = mesh.receiveShadow = true;
      kept.push({geometry: g, finish: finishName.get(mat)});
    }
  }
  // The ghost re-uses these exact BufferGeometry instances (no re-meshing).
  rigCache = rig;
  const tip = finish.get('Stylus:' + signal.uuid);

  // ---- Effort: a thin lit arc around each driven axis. It starts at the
  // link's own direction and sweeps the way the motor is pushing; its length
  // is |torque| / limit. Warm white at light effort, amber at half, a hot
  // orange-red with a slow pulse once the motor is saturated.
  // Arcs sit flush on faces that already exist, inside every capsule:
  // the plinth top (r 82 mm), the outside of the shoulder cradle and of the
  // upper link around the elbow.
  function effortArc(p, r0, r1, place, pad = 3, fold = 1) {
    const pos = [], polar = [], index = [], n = 128;
    for (const side of place.sides) {
      const o = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const a = 2 * Math.PI * i / n, c = Math.cos(a), s = Math.sin(a);
        for (const r of [r0 - pad, r1 + pad]) {
          pos.push(...place.at(r * c, r * s, side));
          polar.push(r * c, r * s);
        }
        if (i < n) index.push(o + 2 * i, o + 2 * i + 1, o + 2 * i + 3, o + 2 * i, o + 2 * i + 3, o + 2 * i + 2);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('polar', new T.Float32BufferAttribute(polar, 2));
    g.setIndex(index);
    const material = new T.ShaderMaterial({
      uniforms: {
        span: {value: 0}, color: {value: new T.Color()}, glow: {value: 0}, pad: {value: pad * .9}, fold: {value: 2 * Math.PI / fold},
        band: {value: new T.Vector2((r0 + r1) / 2, (r1 - r0) / 2)},
      },
      vertexShader: `
        attribute vec2 polar;
        varying vec2 vP;
        void main(){
          vP = polar;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: `
        uniform float span, glow, pad, fold;
        uniform vec3 color;
        uniform vec2 band;
        varying vec2 vP;
        void main(){
          vec2 p = vec2(vP.x, span < 0. ? -vP.y : vP.y);
          float L = abs(span), r = length(p);
          float a = atan(p.y, p.x);
          // fold < 2pi repeats the arc around the axis (the yaw ring has two).
          a = mod(a, fold);
          p = r * vec2(cos(a), sin(a));
          // Distance to a round-capped arc of radius band.x, half-width band.y.
          float d0 = min(length(p - vec2(band.x, 0.)), length(p - band.x * vec2(cos(fold), sin(fold))));
          float d1 = length(p - band.x * vec2(cos(L), sin(L)));
          float d = (a <= L ? abs(r - band.x) : min(d0, d1)) - band.y;
          float px = max(fwidth(r), 1e-4);
          float body = 1. - smoothstep(-px, px, d);
          // Brighter towards the leading end so the push direction reads.
          float k = a <= L ? a / max(L, 1e-3) : (d1 < d0 ? 1. : 0.);
          float core = 1. - clamp(abs(r - band.x) / band.y, 0., 1.);
          vec3 c = color * (.55 + .45 * k * k) * (.75 + .35 * core);
          // A short warm spill around the arc when the motor works hard.
          float h = 1. - clamp(d / pad, 0., 1.);
          float halo = glow * h * h * h * (1. - body);
          gl_FragColor = vec4(c, clamp(body + .4 * halo, 0., 1.));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, side: T.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
    });
    const mesh = new T.Mesh(g, material);
    mesh.visible = false;
    mesh.renderOrder = 2;
    mesh.raycast = () => {};
    p.add(mesh);
    return {mesh, uniforms: material.uniforms, load: 0, reach: .81 / fold};
  }
  const effort = [
    effortArc(turret, 77.2, 81.4, {sides: [0], at: (x, y) => [x, y, 10.1]}, 1.1, 2),
    effortArc(upper, 26.4, 29.4, {sides: [-1, 1], at: (x, z, s) => [x, s * 50.62, z]}),
    effortArc(fore, 12.6, 15.4, {sides: [-1, 1], at: (x, z, s) => [x, s * 32.12, z]}),
  ];

  // Low-pass state lives here so pose() allocates nothing per frame.
  const COOL = new T.Color().setRGB(1, .86, .7), AMBER = new T.Color().setRGB(1, .48, .1),
    HOT = new T.Color().setRGB(1, .1, .03), TOUCH = new T.Color().setRGB(.3, .45, .9);
  let last = -1;
  const NONE = Object.freeze({});
  const smooth = (x, target, a) => x + (target - x) * a;

  // fx (optional, all fields optional; {} renders exactly as without it):
  //   load:  [yaw, shoulder, elbow] actuator torque / torque limit in [-1, 1]
  //   hover: 'Yaw' | 'Shoulder' | 'Elbow' | 'Chuck' | 'Stylus' | null
  //   grab:  same set; the part being dragged
  //   dt:    seconds since the last call, to override the wall-clock filter
  // Effort and touch light are low-passed (~70 ms and ~120 ms).
  function pose(yaw, shoulder, elbow, gap = .012, contact = false, level = -shoulder - elbow, fx = NONE) {
    fx = fx || NONE;
    turret.rotation.z = yaw;
    upper.rotation.y = -shoulder;
    fore.rotation.y = -elbow;
    holder.rotation.y = -level;
    pen.position.z = gap * 1000 - 130;
    tip.color.setHex(contact ? 0x3b6dff : 0x9fa3a7);
    tip.emissive.setHex(contact ? 0x1d4dff : 0x000000);
    tip.emissiveIntensity = contact ? 1.6 : 0;

    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const dt = fx.dt ?? (last < 0 ? 1 : Math.min(.1, Math.max(0, now - last)));
    last = now;
    const fast = 1 - Math.exp(-dt / .07), slow = 1 - Math.exp(-dt / .12);

    const loads = fx.load;
    for (let i = 0; i < 3; i++) {
      const e = effort[i], target = loads ? Math.max(-1, Math.min(1, +loads[i] || 0)) : 0;
      e.load = loads || Math.abs(e.load) > 1e-3 ? smooth(e.load, target, fast) : 0;
      const m = Math.abs(e.load), u = e.uniforms;
      e.mesh.visible = m > .025;
      if (!e.mesh.visible) continue;
      u.span.value = Math.sign(e.load) * (.08 + 2 * e.reach * Math.PI * m);
      // Effort ramp: warm white -> amber -> saturated orange-red.
      if (m < .55) u.color.value.copy(COOL).lerp(AMBER, Math.max(0, (m - .15) / .4));
      else u.color.value.copy(AMBER).lerp(HOT, Math.min(1, (m - .55) / .4));
      const sat = Math.max(0, Math.min(1, (m - .93) / .05));
      const fade = Math.min(1, (m - .025) / .12);
      // Brightness rises with effort but stays under the tone-map shoulder so
      // the limit keeps its red instead of washing towards white.
      u.color.value.multiplyScalar(fade * Math.min(.85 + .6 * m, 1.05) * (1 + .25 * sat * Math.sin(now * 2 * Math.PI * 2.4)));
      u.glow.value = Math.max(0, (m - .45) / .55) * (1 + .5 * sat);
    }

    for (let i = 0; i < touch.length; i++) {
      const t = touch[i], target = fx.grab === t.name ? 1 : fx.hover === t.name ? .5 : 0;
      t.level = smooth(t.level, target, slow);
      if (t.level < 1e-3) t.level = 0;
      t.rim.value.copy(TOUCH).multiplyScalar(t.level);
    }
  }
  pose.parts = {Yaw: turret, Shoulder: upper, Elbow: fore, Chuck: holder, Stylus: pen};
  const named = new Map(Object.entries(pose.parts).map(([k, v]) => [v, k]));
  pose.partOf = object => {
    for (let o = object; o; o = o.parent) if (named.has(o)) return named.get(o);
    return null;
  };
  pose.geometries = rig;
  return pose;
}

// Merged per-part geometries from the first makeMachine(); shared by ghosts.
let rigCache = null;

// ---- Ghost: where the controller is pulling the arm. The same kinematic
// rig and the same geometry, drawn as a faint cool x-ray: a fresnel rim with
// almost no fill. Its surface is pulled ~1 mm inside the real shells, so a
// ghost that coincides with the arm is hidden by it (no z-fighting) and only
// what has drifted out of the arm shows.
//   const ghost = makeGhost(scene);
//   ghost(yaw, shoulder, elbow, lift, opacity[, level]);   // opacity 0 hides it
// lift is the stylus gap in metres (as pose's gap); level defaults to the
// wrist holding the tool vertical. Allocates nothing per call.
export function makeGhost(scene) {
  if (!rigCache) makeMachine(new T.Group());
  const material = new T.ShaderMaterial({
    uniforms: {
      opacity: {value: 0},
      tint: {value: new T.Color().setRGB(.1, .3, .92)},
      inset: {value: -.9},
    },
    vertexShader: `
      uniform float inset;
      varying vec3 vN;
      varying vec3 vV;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position + normal * inset, 1.);
        vN = normalMatrix * normal;
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float opacity;
      uniform vec3 tint;
      varying vec3 vN;
      varying vec3 vV;
      void main(){
        float f = 1. - abs(dot(normalize(vN), normalize(vV)));
        // A thin bright contour over a breath of fill: reads as an outline
        // of the target pose without hiding anything behind it.
        float rim = pow(f, 2.2);
        float a = opacity * (.07 + .8 * rim);
        gl_FragColor = vec4(tint * (.75 + .5 * rim), a);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, toneMapped: false,
  });
  const root = new T.Group();
  root.name = 'Ghost';
  root.visible = false;
  scene.add(root);
  const nodes = {};
  let parent = root;
  // Mount never moves, so it never separates from the real one: skip its
  // meshes. Seam rings are hairlines that only add noise at ghost opacity.
  for (const part of rigCache) {
    const node = new T.Group();
    node.name = 'Ghost' + part.name;
    node.position.copy(part.position);
    node.scale.copy(part.scale);
    parent.add(node);
    nodes[part.name] = parent = node;
    if (part.name === 'Mount') continue;
    for (const {geometry, finish} of part.meshes) {
      if (finish === 'seam') continue;
      const mesh = new T.Mesh(geometry, material);
      mesh.raycast = () => {};
      mesh.renderOrder = 3;
      node.add(mesh);
    }
  }
  const {Yaw, Shoulder, Elbow, Chuck, Stylus} = nodes;
  function ghost(yaw, shoulder, elbow, lift = .012, opacity = 1, level = -shoulder - elbow) {
    const o = Math.max(0, Math.min(1, +opacity || 0));
    root.visible = o > .002;
    if (!root.visible) return;
    material.uniforms.opacity.value = o;
    Yaw.rotation.z = yaw;
    Shoulder.rotation.y = -shoulder;
    Elbow.rotation.y = -elbow;
    Chuck.rotation.y = -level;
    Stylus.position.z = lift * 1000 - 130;
  }
  ghost.object = root;
  ghost.material = material;
  return ghost;
}

// Hover / grab light: a cool fresnel rim plus a faint lift, scaled per part.
// One shared function keeps every part on the same compiled program.
function touchShader(shader) {
  shader.uniforms.touchRim = this.userData.rim;
  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {', 'uniform vec3 touchRim;\nvoid main() {')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        float f = 1. - saturate(dot(normal, normalize(vViewPosition)));
        // Weighted by albedo so dark graphite only cools slightly.
        float lift = .3 + .7 * dot(diffuseColor.rgb, vec3(.3, .59, .11));
        totalEmissiveRadiance += touchRim * lift * (.03 + .8 * f * f * f);
      }`);
}
