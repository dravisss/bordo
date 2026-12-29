// O morro: um bloco esculpido em camadas. As curvas de nível são os degraus do próprio material.
import * as THREE from 'three';
import { noise, smooth, lerp, clamp, rng, paint } from '../kit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function fazTerreno({ porte }) {
  const { P, K, S, LOTES } = porte;

  const HILL = { x: -0.6 * K, z: -2.6 * K };
  const STEP = 0.62,
    DEG = Math.PI / 180;
  const WATER = 0.34,
    FLOOR = [-0.9, -1.6, -2.1, -2.5, -2.5][P];

  function outline(th) {
    // th=0 aponta para a câmera (+z)
    const e = K / Math.hypot(Math.sin(th) / 13.4, Math.cos(th) / 11.6);
    return e * (1 + 0.035 * Math.sin(2 * th + 1) + 0.03 * Math.sin(3 * th + 2.1) + 0.016 * Math.sin(5 * th));
  }
  const inside = (x, z) => Math.hypot(x, z) / outline(Math.atan2(x, z));

  function raw(x, z) {
    const wx = x + noise(x * 0.25, 3, z * 0.25) * 0.9,
      wz = z + noise(x * 0.25, 8, z * 0.25) * 0.9;
    const d = Math.hypot((wx - HILL.x) * 0.94, wz - HILL.z);
    const e = Math.hypot(wx - 8.4 * K, wz + 3.8 * K);
    return (
      0.72 +
      S.amp * Math.exp(-Math.pow(d / S.w, 2.3)) +
      (S.amp2 ? S.amp2 * Math.exp(-Math.pow(e / (3.1 * K), 2.2)) : 0) +
      noise(x * 0.4, 0, z * 0.4) * 0.12
    );
  }
  function base(x, z) {
    const h = raw(x, z),
      k = h / STEP,
      f = k - Math.floor(k);
    return lerp(h, (Math.floor(k) + smooth(0.52, 1, f)) * STEP, 0.72);
  }

  // --- lotes: cada toca nasce onde a encosta tem a altura pedida
  const LOTS = LOTES.map((l) => {
    const a = l.phi * DEG,
      dx = Math.sin(a),
      dz = Math.cos(a);
    let d = 11;
    while (d > 0.5 && raw(HILL.x + dx * d, HILL.z + dz * d) < l.y) d -= 0.03;
    return { s: 1, ...l, a, d, x: HILL.x + dx * d, z: HILL.z + dz * d, dx, dz };
  });
  const lot = Object.fromEntries(LOTS.map((l) => [l.id, l]));
  if (P >= 3) lot.pi = lot.l2a;
  /** Ponto local do lote (x lateral, z para fora da porta) → mundo. */
  const at = (l, x, z) => ({ x: l.x + l.dx * z + l.dz * x, z: l.z + l.dz * z - l.dx * x, y: l.y });

  // --- terreiros planos soltos (chalés, moinho, fogueira)
  const GRANDE = [
    { id: 'chale1', x: -9.2, z: 4.3, r: 1.5, y: 0.9, rot: 0.5 },
    { id: 'chale2', x: -10.4, z: 0.3, r: 1.4, y: 0.95, rot: 1.0 },
    { id: 'torre', x: 10.2, z: 1.6, r: 1.5, y: 0.95, rot: -0.75 },
    { id: 'moinho', x: 8.4, z: -3.8, r: 1.4, y: 2.75, rot: -0.45 },
    { id: 'praca', x: -3.7, z: 9.0, r: 1.9, y: 0.78 },
    { id: 'horta', x: 2.6, z: 8.2, r: 1.5, y: 0.8 },
  ];
  const PADS = [
    [],
    [{ id: 'praca', x: -2.45, z: 2.35, r: 1.35, y: 0.78 }],
    [
      { id: 'praca', x: -2.9, z: 5.0, r: 1.7, y: 0.78 },
      { id: 'horta', x: 2.3, z: 5.5, r: 1.35, y: 0.8 },
    ],
    GRANDE.filter((p) => p.id !== 'chale2').map((p) => ({
      ...p,
      x: p.x * K,
      z: p.z * K,
      y: p.id === 'moinho' ? 2.35 : p.y,
    })),
    GRANDE,
  ][P];
  const pad = Object.fromEntries(PADS.map((p) => [p.id, p]));

  // --- trilhas em coordenadas do morro
  const L = lot,
    N = (l, extra = 1.25) => ({ phi: l.phi, d: l.d + extra * l.s, y: l.y });
  const hillPath = (nodes) => {
    const out = [];
    for (let i = 0; i < nodes.length - 1; i++)
      for (let k = 0; k < 26; k++) {
        const t = k / 26,
          a = nodes[i],
          b = nodes[i + 1],
          s = t * t * (3 - 2 * t),
          phi = lerp(a.phi, b.phi, t) * DEG,
          d = lerp(a.d, b.d, s);
        out.push({ x: HILL.x + Math.sin(phi) * d, z: HILL.z + Math.cos(phi) * d, y: lerp(a.y, b.y, s) });
      }
    return out;
  };
  const flat = (pts) =>
    new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))).getPoints(50);
  const kk = (pts) => flat(pts.map((p) => [p[0] * K, p[1], p[2] * K]));
  const PATHS =
    P >= 3
      ? {
          baixo: hillPath(
            L.l1d
              ? [N(L.l1a), N(L.codex), N(L.claude), N(L.l1d)]
              : [N(L.l1a), N(L.codex), N(L.claude), { ...N(L.claude), phi: 60 }],
          ),
          subida: hillPath([
            L.l1d ? N(L.l1d) : { ...N(L.claude), phi: 60 },
            { phi: 74, d: L.antigravity.d + 1.9, y: 2.3 },
            { phi: 62, d: L.antigravity.d + 1.2, y: 3.1 },
            N(L.antigravity),
          ]),
          meio: hillPath([N(L.antigravity), N(L.hermes), N(L.l2a)]),
          alto:
            P === 4
              ? hillPath([
                  N(L.l2a),
                  { phi: -62, d: L.l3a.d + 1.5, y: 4.2 },
                  N(L.l3a),
                  N(L.l3b),
                  { phi: 60, d: 2.1, y: 6.2 },
                  { phi: 90, d: 0.9, y: 7.0 },
                ])
              : hillPath([
                  N(L.l2a),
                  { phi: -58, d: L.l3a.d + 1.2, y: 4.0 },
                  N(L.l3a),
                  { phi: 60, d: 2.0, y: 5.3 },
                  { phi: 90, d: 0.9, y: 5.75 },
                ]),
          entrada: kk([
            [0.2, 0.75, 11.3],
            [-0.5, 0.78, 9.2],
            [-1.0, 1.05, 7.6],
            [-0.8, 1.35, 6.8],
          ]),
          praca: kk([
            [-0.8, 0.85, 8.4],
            [-2.2, 0.78, 8.8],
            [-3.7, 0.78, 9],
            [-6.6, 0.85, 7.2],
            [-8.6, 0.9, 5],
          ]),
          ...(P === 4 && {
            chales: flat([
              [-8.6, 0.9, 5.2],
              [-9.6, 0.9, 2.6],
              [-9.7, 0.95, 0.8],
            ]),
          }),
          torre: kk([
            [-0.4, 0.8, 9],
            [2.2, 0.85, 9.6],
            [4.2, 0.85, 6.6],
            [6.3, 0.9, 3.4],
            [9.3, 0.95, 2.4],
          ]),
        }
      : P
        ? (() => {
            const d = at(LOTS[0], 0, 1.3),
              m = [d.x, LOTS[0].y, d.z],
              p = pad.praca,
              o = {
                entrada: flat([[0.1, 0.78, 11.6 * K], [0.25, 0.85, lerp(11.6 * K, d.z, 0.5)], m]),
                praca: flat([m, [lerp(p.x, d.x, 0.4), 0.95, lerp(p.z, d.z, 0.45) + 0.3], [p.x, p.y, p.z]]),
              };
            if (P === 2) o.baixo = hillPath([N(LOTS[1]), N(LOTS[0]), N(LOTS[2])]);
            return o;
          })()
        : {};
  /** Volta de quem entrega encomendas. */
  const TRACK =
    P >= 3 ? PATHS.meio.slice(9, 40) : P === 2 ? PATHS.baixo.slice(2, 50) : P ? PATHS.praca.slice(2, 48) : [];
  const samples = Object.values(PATHS).flat();
  function pathAt(x, z) {
    let b = 1e9,
      y = 0,
      sum = 0;
    for (const p of samples) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < b) b = d;
      if (d < 9) {
        const w = 1 / (d + 0.03) ** 3;
        sum += w;
        y += p.y * w;
      }
    }
    return [Math.sqrt(b), sum ? y / sum : 0]; // média ponderada: cruzamentos sem degrau
  }
  const STREAM = kk([
    [6.9, 0, 6.0],
    [8.0, 0, 7.0],
    [9.6, 0, 7.4],
    [12.6, 0, 8.4],
  ]);
  function waterDist(x, z) {
    if (P < 3) return 99;
    let d = Math.hypot(x - 6.7 * K, (z - 6.1 * K) * 1.15) - 1.75 * K - noise(x, 5, z) * 0.18;
    for (const p of STREAM) d = Math.min(d, Math.hypot(p.x - x, p.z - z) - 0.55);
    return d;
  }

  function height(x, z) {
    let h = base(x, z);
    for (const l of LOTS) {
      // o telhado de cada toca é o próprio morro
      const rx = x - l.x,
        rz = z - l.z,
        u = rx * l.dx + rz * l.dz,
        v = rx * l.dz - rz * l.dx,
        s = l.s;
      if (Math.abs(v) > 3 * s || u > 0 || u < -4) continue;
      const q = 1 - (v / (1.75 * s)) ** 2 - ((u + 0.35 * s) / (2.1 * s)) ** 2;
      if (u < -0.3 * s && q > 0) h = Math.max(h, l.y + 1.62 * s * Math.sqrt(q));
    }
    const [pd, py] = pathAt(x, z);
    h = lerp(h, py, 1 - smooth(0.42, 1.15, pd));
    for (const p of PADS) h = lerp(h, p.y, 1 - smooth(p.r * 0.75, p.r * 1.35, Math.hypot(x - p.x, z - p.z)));
    for (const l of LOTS) {
      // terreiro na frente da porta
      const rx = x - l.x,
        rz = z - l.z,
        u = rx * l.dx + rz * l.dz,
        v = rx * l.dz - rz * l.dx,
        s = l.s;
      if (u < -0.3 * s || u > 3.2 || Math.abs(v) > 3) continue;
      const r = Math.hypot(v / 1.75, (u - 0.6 * s) / 1.25) / s;
      h = lerp(h, l.y, (1 - smooth(0.8, 1.35, r)) * smooth(-0.3 * s, 0.02, u));
    }
    const w = waterDist(x, z);
    if (w < 0.7) h = lerp(-0.15, h, smooth(-0.45, 0.6, w));
    return h;
  }

  const C = (h) => new THREE.Color(h);
  const PAL = {
    moss: C('#6f8f4e'),
    moss2: C('#8da75a'),
    deep: C('#48693f'),
    dry: C('#b3a659'),
    soil: C('#8a6444'),
    path: C('#d2b181'),
    sand: C('#d9c293'),
  };
  const EARTH = ['#8a5a3c', '#a87348', '#7a4d36', '#b98a57'].map(C);
  const STRATA = [
    ['#5f7f45', 0.16],
    ['#5b4030', 0.32],
    ['#a8623f', 0.42],
    ['#c98f55', 0.36],
    ['#8d5139', 0.3],
    ['#d3b27c', 0.44],
    ['#93806a', 0.36],
    ['#6d6258', 9],
  ];

  function buildTerrain(
    materials,
    shades,
    RN = Math.round(135 * Math.sqrt(K)),
    TN = Math.round(300 * Math.sqrt(K)),
  ) {
    const pos = [],
      color = [],
      idx = [],
      c = new THREE.Color();
    for (let i = 0; i <= RN; i++)
      for (let j = 0; j <= TN; j++) {
        const th = (j / TN) * Math.PI * 2,
          r = outline(th) * Math.pow(i / RN, 0.8),
          x = Math.sin(th) * r,
          z = Math.cos(th) * r;
        const y = height(x, z) - smooth(0.975, 1, r / outline(th)) * 0.1;
        pos.push(x, y, z);
        const gx = (height(x + 0.09, z) - height(x - 0.09, z)) / 0.18,
          gz = (height(x, z + 0.09) - height(x, z - 0.09)) / 0.18,
          slope = Math.hypot(gx, gz);
        const n = noise(x * 0.55, 1, z * 0.55),
          n2 = noise(x * 2.2, 7, z * 2.2);
        c.copy(PAL.moss)
          .lerp(PAL.moss2, smooth(-0.2, 0.7, n))
          .lerp(PAL.dry, smooth(0.25, 0.8, noise(x * 0.33, 20, z * 0.33)) * 0.45)
          .lerp(PAL.deep, smooth(0.1, 0.7, -n) * 0.6);
        const cliff = smooth(1.0, 2.0, slope + n2 * 0.25);
        if (cliff > 0) {
          const b = (y + n * 0.22 + n2 * 0.05) / 0.46,
            k = ((Math.floor(b) % 4) + 4) % 4,
            line = smooth(0.8, 0.95, b - Math.floor(b));
          c.lerp(EARTH[k], cliff * 0.9).multiplyScalar(1 - line * 0.28 * cliff);
        }
        const [pd] = pathAt(x, z);
        c.lerp(PAL.path, 1 - smooth(0.26, 0.52, pd + n2 * 0.1));
        for (const l of LOTS) {
          const p = at(l, 0, 0.75 * l.s);
          c.lerp(PAL.path, (1 - smooth(0.5, 1.1, Math.hypot(x - p.x, z - p.z) / l.s + n2 * 0.14)) * 0.9);
        }
        const pr = pad.praca;
        if (pr) c.lerp(PAL.path, (1 - smooth(1.4, 2.0, Math.hypot(x - pr.x, z - pr.z) + n2 * 0.25)) * 0.85);
        const w = waterDist(x, z);
        if (w < 0.6) c.lerp(PAL.sand, 1 - smooth(0.05, 0.45, w + n2 * 0.1));
        let ao = 1;
        for (const s of shades) {
          const d = Math.hypot(x - s.x, z - s.z) / s.r;
          if (d < 1.5) ao *= 1 - (1 - smooth(0.55, 1.5, d)) * (s.k ?? 0.35);
        }
        c.multiplyScalar(Math.max(0.5, ao));
        color.push(c.r, c.g, c.b);
        if (i < RN && j < TN) {
          const a = i * (TN + 1) + j,
            b = a + TN + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    top.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    top.setIndex(idx);
    top.computeVertexNormals();
    const g = new THREE.Group(),
      tm = new THREE.Mesh(top, materials.moss);
    tm.castShadow = tm.receiveShadow = true;
    tm.name = 'terreno';
    g.add(tm);

    // corte lateral: folhas de argila, terra e cortiça empilhadas
    const sp = [],
      sc = [],
      si = [],
      SN = TN > 130 ? 40 : 20;
    for (let i = 0; i <= SN; i++)
      for (let j = 0; j <= TN; j++) {
        const th = (j / TN) * Math.PI * 2,
          R = outline(th),
          ex = Math.sin(th) * R,
          ez = Math.cos(th) * R,
          top0 = height(ex, ez) - 0.1;
        const y = lerp(top0, FLOOR, i / SN),
          wob = noise(ex * 0.6, 2, ez * 0.6) * 0.16;
        let depth = top0 - y + wob * (i ? 1 : 0),
          k = 0;
        while (k < STRATA.length - 1 && depth > STRATA[k][1]) depth -= STRATA[k++][1];
        const out = i === 0 ? 1 : 1 + (k % 2 ? -0.006 : 0.004) + noise(ex * 1.4, y * 3, ez * 1.4) * 0.004;
        sp.push(ex * out, y, ez * out);
        c.set(STRATA[k][0]).multiplyScalar(1 + noise(ex * 3, y * 9, ez * 3) * 0.12);
        sc.push(c.r, c.g, c.b);
        if (i < SN && j < TN) {
          const a = i * (TN + 1) + j,
            b = a + TN + 1;
          si.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    const side = new THREE.BufferGeometry();
    side.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    side.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
    side.setIndex(si);
    side.computeVertexNormals();
    const sm = new THREE.Mesh(side, materials.stone);
    sm.castShadow = sm.receiveShadow = true;
    g.add(sm);

    // base de madeira
    const shape = new THREE.Shape();
    for (let j = 0; j <= 120; j++) {
      const th = (j / 120) * Math.PI * 2,
        R = outline(th) + 0.55;
      shape[j ? 'lineTo' : 'moveTo'](Math.sin(th) * R, Math.cos(th) * R);
    }
    const pl = new THREE.ExtrudeGeometry(shape, {
      depth: 0.55,
      bevelEnabled: true,
      bevelSize: 0.14,
      bevelThickness: 0.14,
      bevelSegments: 4,
      curveSegments: 1,
    });
    pl.rotateX(Math.PI / 2);
    pl.scale(1, 1, 1);
    pl.translate(0, FLOOR - 0.1, 0);
    pl.deleteAttribute('uv');
    paint(pl, '#6b4630');
    const pm = new THREE.Mesh(pl, materials.wood);
    pm.castShadow = pm.receiveShadow = true;
    g.add(pm);
    return g;
  }

  function buildWater(uTime) {
    const TN = 60,
      RN = 16,
      pos = [],
      idx = [];
    for (let i = 0; i <= RN; i++)
      for (let j = 0; j <= TN; j++) {
        const th = 0.45 + (j / TN) * 1.0,
          R = outline(th) * 0.998,
          r = R * lerp(0.35, 1, i / RN);
        pos.push(Math.sin(th) * r, WATER, Math.cos(th) * r);
        if (i < RN && j < TN) {
          const a = i * (TN + 1) + j,
            b = a + TN + 1;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.MeshPhysicalMaterial({
      color: '#2f7f80',
      roughness: 0.16,
      metalness: 0,
      transparent: true,
      opacity: 0.86,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
    });
    m.onBeforeCompile = (s) => {
      s.uniforms.uT = uTime;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;uniform float uT;')
        .replace(
          '#include <normal_fragment_maps>',
          `normal=normalize(normal+.09*vec3(sin(vW.x*5.+uT+sin(vW.z*3.)),0.,cos(vW.z*6.-uT*.8+sin(vW.x*4.))));`,
        );
    };
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Relva de maquetista: tufos aplicados à mão, nunca sobre trilha, porta ou água. */
  function buildGrass(material, blocked) {
    const prev = material.onBeforeCompile;
    material.onBeforeCompile = (s) => {
      prev(s);
      s.fragmentShader = s.fragmentShader.replace(
        '#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\nnormal*=faceDirection;',
      );
    };
    material.customProgramCacheKey = () => 'relva'; // folha fina iluminada igual dos dois lados
    const blades = [];
    const r = rng(5);
    for (let i = 0; i < 5; i++) {
      const bh = 0.17 + r() * 0.1,
        b = new THREE.BufferGeometry();
      b.setAttribute('position', new THREE.Float32BufferAttribute([-0.017, 0, 0, 0.017, 0, 0, 0, bh, 0], 3));
      b.setAttribute(
        'normal',
        new THREE.Float32BufferAttribute([-0.3, 0.8, 0.5, 0.3, 0.8, 0.5, 0, 0.9, 0.4], 3),
      );
      b.rotateY(i * 1.3);
      b.rotateX((r() - 0.5) * 0.9);
      b.rotateZ((r() - 0.5) * 0.9);
      b.translate((r() - 0.5) * 0.09, 0, (r() - 0.5) * 0.09);
      blades.push(paint(b, '#ffffff'));
    }
    const geo = mergeGeometries(blades),
      N = Math.round(15000 * K * K),
      mesh = new THREE.InstancedMesh(geo, material, N),
      m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      e = new THREE.Euler(),
      c = new THREE.Color();
    let k = 0,
      tries = 0;
    while (k < N && tries++ < 60000) {
      const th = r() * Math.PI * 2,
        R = outline(th) * Math.sqrt(r()) * 0.985,
        x = Math.sin(th) * R,
        z = Math.cos(th) * R;
      if (noise(x * 0.8, 30, z * 0.8) < -0.28 || waterDist(x, z) < 0.25 || pathAt(x, z)[0] < 0.5) continue;
      if (blocked.some((b) => Math.hypot(x - b.x, z - b.z) < b.r)) continue;
      const y = height(x, z);
      if (Math.abs(height(x + 0.12, z) - y) + Math.abs(height(x, z + 0.12) - y) > 0.34) continue;
      const s = 0.65 + r() * 0.75;
      e.set(0, r() * 6.3, 0);
      m.compose(new THREE.Vector3(x, y - 0.02, z), q.setFromEuler(e), new THREE.Vector3(s, s, s));
      mesh.setMatrixAt(k, m);
      c.copy(PAL.moss2)
        .lerp(PAL.dry, r() * 0.5)
        .lerp(PAL.deep, r() * 0.45)
        .multiplyScalar(0.95 + r() * 0.3);
      mesh.setColorAt(k++, c);
    }
    mesh.count = k;
    mesh.receiveShadow = true;
    return mesh;
  }

  return {
    HILL,
    WATER,
    FLOOR,
    outline,
    inside,
    LOTS,
    lot,
    at,
    PADS,
    pad,
    PATHS,
    TRACK,
    pathAt,
    waterDist,
    height,
    buildTerrain,
    buildWater,
    buildGrass,
  };
}
