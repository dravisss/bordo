// Objetos que só existem nas vilas de um habitat. Não medem nada: são cenário.
// Nada cobre porta, trilha, praça, obra, quadro ou o anel de 90 dias; cada peça procura um lugar livre.
import * as THREE from 'three';
import { Builder, knead, rbox, ball, cyl, tube, torus, xf, noise, rng } from '../kit.js';
import { semente } from '../monumentos.js';

export function fazCenario({ porte, terreno, casas, lugares }) {
  const { P } = porte;
  const { LOTS, at, pad, height, inside, outline, pathAt, waterDist, buildWater, FLOOR } = terreno;
  const { obraAt } = casas;
  const { PLACES, inView } = lugares;

  const MAD = '#7a5236',
    MAD_L = '#a77a4d',
    MAD_D = '#4c3324',
    FERRO = '#3c4244',
    OURO = '#e0aa3a',
    PI = Math.PI;

  /** Acha chão livre e plano para uma peça de raio r; prefere a frente, onde se vê. */
  function lugar(r, usados, trees, sorte, nota) {
    let best = null,
      bs = -1e9;
    const o = obraAt(),
      quadros = Object.values(PLACES);
    for (let i = 0; i < 1400; i++) {
      const th = sorte() * PI * 2,
        R = outline(th) * Math.sqrt(sorte()) * 0.9,
        x = Math.sin(th) * R,
        z = Math.cos(th) * R,
        d = (p) => Math.hypot(x - p.x, z - p.z);
      if (
        inside(x, z) > 1 - (r + 0.12) / outline(th) ||
        waterDist(x, z) < r + 0.3 ||
        pathAt(x, z)[0] < r + 0.3
      )
        continue;
      if (
        d(o) < r + 0.95 ||
        quadros.some((p) => d(p) < r + 0.85) ||
        usados.some((p) => d(p) < r + p.r + 0.12) ||
        trees.some((t) => d(t) < r + 0.42)
      )
        continue;
      if (
        LOTS.some((l) => d(at(l, 0, -0.6)) < 1.75 * l.s + r || d(at(l, 0, 0.9)) < 1.15 * l.s + r) ||
        Object.values(pad).some((p) => d(p) < p.r + r)
      )
        continue;
      const y = height(x, z);
      if (
        [0, 1, 2, 3].some(
          (k) =>
            Math.abs(height(x + Math.cos((k * PI) / 2) * r, z + Math.sin((k * PI) / 2) * r) - y) >
            0.2 * r + 0.06,
        )
      )
        continue;
      const atras =
        quadros.some((p) => p.z > z && p.z - z < 3 && Math.abs(p.x - x) < 0.75 + r) ||
        LOTS.some((l) => l.z + 0.4 > z && l.z - z < 3 && Math.abs(l.x - x) < 1.5 * l.s + r);
      const s = nota
        ? nota(x, z) + sorte() * 0.1
        : z / outline(0) - (inView(x, z) ? 0.5 : 0) - (atras ? 2 : 0) + sorte() * 0.5;
      if (s > bs) {
        bs = s;
        best = { x, y, z, r };
      }
    }
    if (best) usados.push(best);
    return best;
  }
  /** Casco com proa, popa e borda, por fora e por dentro. */
  function casco(L, W, H) {
    const pos = [],
      idx = [],
      A = 18,
      C = 8;
    for (const [k, inv] of [
      [1, 0],
      [0.88, 1],
    ]) {
      const o = pos.length / 3;
      for (let i = 0; i <= A; i++)
        for (let j = 0; j <= C; j++) {
          const t = (i / A) * 2 - 1,
            w = ((Math.pow(1 - Math.pow(Math.abs(t), t > 0 ? 2.2 : 4), 0.7) * W) / 2) * k,
            a = (j / C - 0.5) * PI,
            sobe = 0.32 * t * t * H;
          pos.push(
            ((t * L) / 2) * (inv ? 0.94 : 1),
            H * (1 - Math.cos(a) * (inv ? 0.86 : 1)) + sobe,
            Math.sin(a) * w,
          );
        }
      for (let i = 0; i < A; i++)
        for (let j = 0; j < C; j++) {
          const a = o + i * (C + 1) + j,
            b = a + C + 1;
          inv ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  const barril = (B, m, n = 1) =>
    B.at(m, () => {
      B.add(
        'wood',
        knead(
          new THREE.LatheGeometry(
            [
              [0, 0],
              [0.17, 0],
              [0.225, 0.22],
              [0.17, 0.46],
              [0.15, 0.46],
              [0.15, 0.43],
              [0, 0.43],
            ].map((q) => new THREE.Vector2(...q)),
            16,
          ),
          0.01,
          5,
          n,
        ),
        n % 2 ? MAD_L : MAD,
      );
      for (const y of [0.1, 0.36]) B.add('clay', torus(0.208, 0.016), FERRO, xf(0, y, 0, PI / 2));
    });
  const caveira = (B, m) =>
    B.at(m, () => {
      B.add('clay', ball(0.13, 3), '#efe6cf', xf(0, 0.13, 0, 0, 0, 0, [1, 0.95, 1]));
      B.add('clay', rbox(0.14, 0.09, 0.12, 0.03), '#e6dcc3', xf(0, 0.045, 0.05));
      for (const s of [-1, 1]) B.add('clay', ball(0.037, 2), '#2a2622', xf(s * 0.05, 0.135, 0.108));
    });

  const PECAS = {
    bau: [
      0.55,
      (B) => {
        B.add('wood', knead(rbox(0.78, 0.36, 0.48, 0.03), 0.015, 4, 2), MAD, xf(0, 0.19, 0));
        B.add(
          'wood',
          new THREE.CylinderGeometry(0.25, 0.25, 0.78, 16, 1, false, 0, PI),
          MAD,
          xf(0, 0.4, -0.27, -1.05, 0, 0).multiply(xf(0, 0, 0.22, 0, 0, PI / 2)),
        );
        for (const x of [-0.3, 0, 0.3])
          B.add('clay', rbox(0.06, 0.385, 0.505, 0.01), x ? FERRO : OURO, xf(x, 0.19, 0));
        B.add('clay', rbox(0.12, 0.13, 0.04, 0.02), OURO, xf(0, 0.3, 0.255));
        const r = rng(4);
        for (let i = 0; i < 46; i++) {
          const a = r() * 6.3,
            d = Math.sqrt(r());
          B.add(
            'clay',
            cyl(0.05, 0.05, 0.016, 10),
            i % 5 ? OURO : '#f2cf6a',
            xf(
              Math.cos(a) * d * 0.32,
              0.37 + (1 - d) * 0.13,
              Math.sin(a) * d * 0.17,
              r() * 0.9 - 0.45,
              0,
              r() * 0.9 - 0.45,
            ),
          );
        }
        for (let i = 0; i < 9; i++)
          B.add(
            'clay',
            cyl(0.05, 0.05, 0.016, 10),
            OURO,
            xf(-0.3 + r() * 0.7, 0.03, 0.32 + r() * 0.2, r() * 0.3, 0, r() * 0.3),
          );
        B.add('clay', new THREE.OctahedronGeometry(0.06), '#c4433c', xf(0.12, 0.5, 0.06));
        B.add('clay', new THREE.OctahedronGeometry(0.05), '#2f8f86', xf(-0.15, 0.48, 0.09));
      },
    ],
    barris: [
      0.55,
      (B) => {
        barril(B, xf(-0.24, 0, -0.1), 1);
        barril(B, xf(0.25, 0, -0.16), 2);
        barril(B, xf(0.02, 0.22, 0.32, 0, 0.35, PI / 2).multiply(xf(0, -0.23, 0)), 3);
        caveira(B, xf(-0.24, 0.45, -0.1, 0, 0.3));
      },
    ],
    canhao: [
      0.62,
      (B) => {
        B.at(xf(0, 0.4, 0, 0.16), () => {
          B.add(
            'clay',
            new THREE.LatheGeometry(
              [
                [0, -0.52],
                [0.05, -0.52],
                [0.06, -0.46],
                [0.15, -0.42],
                [0.155, -0.1],
                [0.135, -0.08],
                [0.115, 0.42],
                [0.15, 0.46],
                [0.15, 0.55],
                [0.085, 0.55],
                [0.08, 0.3],
                [0, 0.3],
              ].map((q) => new THREE.Vector2(...q)),
              18,
            ),
            FERRO,
            xf(0, 0, 0, PI / 2),
          );
          for (const z of [-0.36, -0.08]) B.add('clay', torus(0.15, 0.018), '#596163', xf(0, 0, z));
        });
        for (const s of [-1, 1]) {
          B.add('wood', knead(rbox(0.09, 0.24, 0.72, 0.03), 0.015, 4, s + 3), MAD, xf(s * 0.18, 0.24, -0.1));
          for (const z of [-0.34, 0.14]) {
            B.add('wood', cyl(0.12, 0.12, 0.07, 14), MAD_D, xf(s * 0.27, 0.12, z, 0, 0, PI / 2));
            B.add('clay', cyl(0.03, 0.03, 0.09, 8), OURO, xf(s * 0.28, 0.12, z, 0, 0, PI / 2));
          }
        }
        B.add('wood', rbox(0.3, 0.06, 0.6, 0.02), MAD_L, xf(0, 0.15, -0.1));
        for (const [x, y, z] of [
          [0.46, 0.08, 0.3],
          [0.46, 0.08, 0.13],
          [0.31, 0.08, 0.33],
          [0.42, 0.2, 0.25],
        ])
          B.add('clay', ball(0.082, 2), FERRO, xf(x, y, z));
      },
    ],
    ancora: [
      0.45,
      (B) =>
        B.at(xf(0, 0.02, -0.1, -0.24, 0, 0.2), () => {
          B.add('clay', cyl(0.045, 0.06, 1.0, 10), FERRO, xf(0, 0.55, 0));
          B.add('clay', torus(0.1, 0.026), FERRO, xf(0, 1.13, 0));
          B.add('wood', knead(cyl(0.045, 0.045, 0.62, 9), 0.01, 5, 1), MAD_L, xf(0, 0.94, 0, 0, 0, PI / 2));
          B.add('clay', torus(0.38, 0.048, PI * 0.86), FERRO, xf(0, 0.42, 0, 0, 0, PI * 1.07));
          for (const s of [-1, 1])
            B.add(
              'clay',
              new THREE.ConeGeometry(0.11, 0.24, 4),
              FERRO,
              xf(s * 0.38, 0.4, 0, 0, 0, s * 0.35, [1, 1, 0.5]),
            );
          B.add(
            'wood',
            tube(
              [
                [0, 1.1, 0.03],
                [0.2, 0.8, 0.12],
                [-0.1, 0.45, 0.13],
                [0.3, 0.1, 0.2],
                [0.55, 0.0, 0.3],
              ],
              0.024,
              26,
              6,
            ),
            '#cbb184',
          );
        }),
    ],
    timao: [
      0.45,
      (B) => {
        B.add('wood', knead(rbox(0.16, 0.6, 0.16, 0.04), 0.02, 4, 1), MAD_D, xf(0, 0.3, -0.08));
        B.at(xf(0, 0.68, 0.06, -0.12), () => {
          B.add('wood', torus(0.3, 0.036), MAD_L);
          B.add('clay', torus(0.21, 0.014), OURO);
          B.add('clay', cyl(0.075, 0.075, 0.1, 12), OURO, xf(0, 0, 0, PI / 2));
          for (let i = 0; i < 4; i++)
            B.add('wood', cyl(0.02, 0.02, 0.88, 7), MAD_L, xf(0, 0, 0, 0, 0, (i * PI) / 4));
        });
      },
    ],
  };

  function bandeira(w, h) {
    const c = document.createElement('canvas');
    c.width = 384;
    c.height = 256;
    const x = c.getContext('2d');
    x.fillStyle = '#23272a';
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(372, 6);
    for (const [a, b] of [
      [352, 34],
      [380, 62],
      [346, 96],
      [376, 132],
      [350, 160],
      [378, 200],
      [352, 226],
      [366, 250],
    ])
      x.lineTo(a, b);
    x.lineTo(0, 256);
    x.fill();
    x.strokeStyle = x.fillStyle = '#efe6cf';
    x.lineCap = 'round';
    x.lineWidth = 17;
    for (const s of [-1, 1]) {
      x.beginPath();
      x.moveTo(180 - 78, 150 - s * 44);
      x.lineTo(180 + 78, 150 + s * 44);
      x.stroke();
      for (const e of [-1, 1])
        for (const k of [-9, 9]) {
          x.beginPath();
          x.arc(180 + e * 82 + k * 0.4, 150 + e * s * 46 + k, 11, 0, 7);
          x.fill();
        }
    }
    x.strokeStyle = '#23272a';
    x.lineWidth = 12;
    x.beginPath();
    x.ellipse(180, 98, 57, 52, 0, 0, 7);
    x.stroke();
    x.beginPath();
    x.ellipse(180, 98, 55, 50, 0, 0, 7);
    x.fill();
    x.fillRect(150, 124, 60, 42);
    x.fillStyle = '#23272a';
    for (const s of [-1, 1]) {
      x.beginPath();
      x.ellipse(180 + s * 23, 104, 15, 17, 0, 0, 7);
      x.fill();
    }
    x.beginPath();
    x.moveTo(180, 118);
    x.lineTo(171, 136);
    x.lineTo(189, 136);
    x.fill();
    for (const k of [-15, 0, 15]) x.fillRect(178 + k, 148, 4, 18);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    const g = new THREE.PlaneGeometry(w, h, 12, 4);
    g.translate(w / 2, 0, 0);
    const m = new THREE.Mesh(
        g,
        new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 }),
      ),
      base = g.attributes.position.array.slice();
    m.castShadow = true;
    return {
      m,
      onda(t) {
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const u = base[i * 3] / w;
          p.setZ(i, Math.sin(u * 6 - t * 3.2) * 0.1 * u * w);
          p.setY(i, base[i * 3 + 1] - u * u * 0.07 * h);
        }
        p.needsUpdate = true;
        g.computeVertexNormals();
      },
    };
  }

  function pirata(M, village, uAgua, slug) {
    const g = new THREE.Group(),
      B = new Builder(),
      sorte = rng(1 + Math.floor(semente(slug) * 9999)),
      trees = village.trees || [],
      usados = [],
      passos = [];
    // cais: escolhe na borda da frente um trecho sem água, trilha, árvore, obra ou quadro
    const o = obraAt(),
      quadros = Object.values(PLACES),
      custo = (a) => {
        const R = outline(a) - 0.6,
          x = Math.sin(a) * R,
          z = Math.cos(a) * R,
          d = (p) => Math.hypot(x - p.x, z - p.z);
        return (
          Math.abs(Math.abs(a) - 1.0) +
          (a < 0 ? 0.25 : 0) +
          (waterDist(x, z) < 1.3 ? 9 : 0) +
          (d(o) < 1.5 ? 5 : 0) +
          (quadros.some((p) => d(p) < 1.4) ? 5 : 0) +
          trees.filter((t) => d(t) < 1.2).length * 2 +
          (Object.values(pad).some((p) => d(p) < p.r + 0.7) ? 3 : 0)
        );
      };
    const a = [0.6, 0.75, 0.9, 1.05, 1.2, 1.35, 1.5, -0.6, -0.75, -0.9, -1.05, -1.2, -1.35, -1.5].reduce(
        (m, x) => (custo(x) < custo(m) ? x : m),
      ),
      k = [0.62, 0.8, 1, 1.15, 1.25][P],
      R = outline(a),
      cx = Math.sin(a) * R,
      cz = Math.cos(a) * R;
    const y0 = height(cx * 0.95, cz * 0.95),
      mar = FLOOR - 0.5,
      D = xf(cx, 0, cz, 0, a),
      fim = 1.05 + 0.75 * k,
      L = 0.62 * k,
      piso = y0 + 0.1;
    usados.push({ x: cx - Math.sin(a) * 0.4, z: cz - Math.cos(a) * 0.4, r: 0.75 * k });
    B.at(D, () => {
      const n = Math.round((fim + 0.75 * k) / 0.17);
      for (let i = 0; i <= n; i++)
        if (i !== n - 3)
          B.add(
            'wood',
            knead(rbox(L * 1.12 + noise(i * 3.1) * 0.14, 0.055, 0.145, 0.02), 0.02, 5, i),
            i % 3 ? MAD_L : '#8d6a48',
            xf(noise(i * 1.7) * 0.03, piso, -0.75 * k + i * 0.17, 0, noise(i * 2.3) * 0.07),
            0.25,
          );
      for (const s of [-1, 1]) {
        B.add(
          'wood',
          rbox(0.08, 0.09, fim + 0.7 * k, 0.02),
          MAD_D,
          xf(s * L * 0.42, piso - 0.075, (fim - 0.72 * k) / 2),
        );
        for (const [z, h] of [
          [fim - 0.08, 0.36],
          [0.86, 0.12],
        ]) {
          const H = piso + h - mar + 0.2;
          B.add(
            'wood',
            knead(cyl(0.085, 0.11, H, 10), 0.025, 3, z * 9 + s),
            MAD_D,
            xf(s * L * 0.55, piso + h - H / 2, z),
          );
          B.add('clay', torus(0.1, 0.022), '#cbb184', xf(s * L * 0.55, piso - 0.15, z, PI / 2));
        }
        B.add('wood', rbox(0.05, 1.0 * k, 0.05, 0.015), MAD, xf(s * L * 0.3, piso - 0.5 * k, 0.45, 0.95));
      }
      const alt = piso - mar,
        m = Math.floor(alt / 0.2);
      for (const s of [-1, 1])
        B.add('wood', rbox(0.045, alt, 0.045, 0.012), MAD, xf(s * 0.13, mar + alt / 2, fim + 0.07));
      for (let i = 1; i < m; i++)
        B.add('wood', cyl(0.018, 0.018, 0.26, 6), MAD_L, xf(0, mar + i * 0.2, fim + 0.07, 0, 0, PI / 2));
      for (const z of [fim - 0.08, 0.86])
        for (const s of [-1, 1]) {
          const w = L * 1.1,
            h = Math.min(1.1, (piso - mar) * 0.45);
          B.add(
            'wood',
            rbox(0.05, Math.hypot(w, h), 0.04, 0.012),
            MAD,
            xf(0, piso - 0.2 - h / 2, z + s * 0.03, 0, 0, s * Math.atan2(w, h)),
          );
        }
      barril(B, xf(-L * 0.28, piso + 0.03, fim - 0.75, 0, 0, 0, 0.62), 5);
      // lanterna na ponta
      B.add('wood', cyl(0.025, 0.03, 0.62, 7), MAD_D, xf(L * 0.55, piso + 0.6, fim - 0.08));
      B.add(
        'wood',
        cyl(0.02, 0.02, 0.26, 6),
        MAD_D,
        xf(L * 0.55 + 0.1, piso + 0.88, fim - 0.08, 0, 0, PI / 2),
      );
      B.add('wood', new THREE.ConeGeometry(0.1, 0.09, 8), FERRO, xf(L * 0.55 + 0.2, piso + 0.83, fim - 0.08));
    });
    village.lanterns.push(new THREE.Vector3(L * 0.55 + 0.2, piso + 0.72, fim - 0.08).applyMatrix4(D));
    // o pedaço de mar, encostado na base; o anel de 90 dias fica à vista
    const forma = (f) => {
      const s = new THREE.Shape();
      for (let i = 0; i <= 72; i++) {
        const t = (i / 72) * PI * 2,
          r = (1 + 0.07 * Math.sin(3 * t + 1) + 0.04 * Math.sin(5 * t)) * k;
        s[i ? 'lineTo' : 'moveTo'](
          Math.cos(t) * (2.9 * r + f),
          -(Math.sin(t) * (1.95 * r + f) + 0.5 + 1.45 * k),
        );
      }
      return s;
    };
    const pl = new THREE.ExtrudeGeometry(forma(0.05), {
      depth: 0.18,
      bevelEnabled: true,
      bevelSize: 0.08,
      bevelThickness: 0.06,
      bevelSegments: 3,
      curveSegments: 1,
    });
    pl.rotateX(-PI / 2);
    B.add('wood', pl, '#6b4630', D.clone().multiply(xf(0, FLOOR - 0.74, 0)));
    const ag = new THREE.ShapeGeometry(forma(-0.03));
    ag.rotateX(-PI / 2);
    const am = buildWater(uAgua).material;
    am.color.set('#0d5a60');
    am.opacity = 1;
    am.transparent = false;
    am.roughness = 0.5;
    am.clearcoat = 0.25;
    am.envMapIntensity = 0.25;
    const agua = new THREE.Mesh(ag, am);
    agua.receiveShadow = true;
    agua.applyMatrix4(D.clone().multiply(xf(0, mar + 0.012, 0)));
    g.add(agua);
    B.at(D, () => {
      for (const [x, z, s] of [
        [-1.95, 1.35, 0.42],
        [-1.5, 1.85, 0.26],
        [2.35, 0.9, 0.3],
        [-0.6, 2.85, 0.17],
      ]) {
        B.add(
          'stone',
          knead(ball(s * k, 3), 0.13, 2.5, x * 7),
          '#55605f',
          xf(x * k, mar + 0.04, 0.3 + z * k, 0, x, 0, [1, 1.15, 0.9]),
        );
        B.add(
          'clay',
          torus(s * k * 1.08, 0.014),
          '#d8e4dc',
          xf(x * k, mar + 0.02, 0.3 + z * k, PI / 2, 0, 0, [1, 0.9, 0.5]),
        );
      }
    });
    // bote amarrado, balançando
    const Bb = new Builder(),
      bote = new THREE.Group(),
      S = 1.15 * k;
    Bb.at(xf(0, 0, 0, 0, 0, 0, S), () => {
      Bb.add('wood', casco(1.5, 0.66, 0.34), MAD);
      Bb.add(
        'wood',
        tube(
          [
            [0.76, 0.46, 0],
            [0.4, 0.37, 0.27],
            [-0.2, 0.35, 0.33],
            [-0.72, 0.43, 0.1],
            [-0.72, 0.43, -0.1],
            [-0.2, 0.35, -0.33],
            [0.4, 0.37, -0.27],
            [0.76, 0.46, 0],
          ],
          0.025,
          50,
          6,
        ),
        '#c4553a',
      );
      for (const x of [-0.35, 0.15]) Bb.add('wood', rbox(0.15, 0.035, 0.56, 0.012), MAD_L, xf(x, 0.27, 0));
      for (const s of [-1, 1]) {
        Bb.add('wood', cyl(0.016, 0.016, 1.0, 6), MAD_L, xf(0, 0.39, s * 0.12, 0, s * 0.12, PI / 2));
        Bb.add('wood', rbox(0.2, 0.02, 0.09, 0.01), MAD_L, xf(0.52, 0.39, s * 0.06, 0, s * 0.12));
      }
    });
    Bb.build(M, bote);
    const Pb = D.clone().multiply(xf(1.45 * k, mar - 0.06, 0.6 + 1.75 * k, 0, -0.75)),
      wrap = new THREE.Group();
    wrap.applyMatrix4(Pb);
    wrap.add(bote);
    g.add(wrap);
    passos.push((t) => {
      bote.position.y = Math.sin(t * 1.4) * 0.025;
      bote.rotation.set(Math.sin(t * 1.1) * 0.05, 0, Math.sin(t * 1.4 + 1) * 0.03);
    });
    // em terra: mastro e peças, mais peças em vila maior
    // o pano fica do lado de fora, sem passar na frente de quadro, porta ou praça
    const pano = [0.7, 1.15, 1.35, 1.6, 1.75][P],
      tapa = [
        ...quadros.map((p) => [p, 0.75]),
        ...LOTS.map((l) => [l, 1.1 * l.s]),
        ...Object.values(pad).map((p) => [p, p.r]),
      ];
    const mastro = lugar(0.3, usados, trees, sorte, (x, z) => {
      const l = x < 0 ? -1 : 1,
        x0 = Math.min(x, x + l * pano),
        x1 = Math.max(x, x + l * pano);
      return (
        -tapa.filter(([p, m]) => p.z < z + 0.3 && p.x + m > x0 && p.x - m < x1).length * 2 -
        (x > 0 ? 0.3 : 0) +
        (0.35 * z) / outline(0) +
        (0.5 * Math.abs(x)) / outline(PI / 2)
      );
    });
    if (mastro) {
      const H = [1.7, 2.7, 3.3, 3.9, 4.2][P],
        w = pano,
        f = bandeira(w, w * 0.67);
      B.at(xf(mastro.x, mastro.y, mastro.z), () => {
        B.add('wood', knead(cyl(0.035, 0.06, H, 9), 0.015, 3, 1), MAD_D, xf(0, H / 2 - 0.05, 0));
        B.add('clay', ball(0.07, 2), OURO, xf(0, H, 0));
        for (let i = 0; i < 6; i++)
          B.add(
            'stone',
            knead(ball(0.13, 2), 0.05, 5, i),
            '#6a7371',
            xf(Math.cos(i * 1.05) * 0.17, 0.03, Math.sin(i * 1.05) * 0.17),
          );
      });
      f.m.position.set(mastro.x, mastro.y + H - w * 0.36, mastro.z);
      f.m.rotation.y = mastro.x < 0 ? PI - 0.15 : 0.15;
      g.add(f.m);
      f.onda(0);
      passos.push(f.onda);
    }
    for (const id of [
      ['bau'],
      ['bau', 'canhao', 'barris'],
      ['bau', 'canhao', 'barris', 'ancora'],
      ['bau', 'canhao', 'barris', 'ancora', 'timao'],
      ['bau', 'canhao', 'barris', 'ancora', 'timao', 'barris', 'canhao'],
    ][P]) {
      const s = P ? 1.12 : 0.75,
        [r, faz] = PECAS[id],
        l = lugar(r * s, usados, trees, sorte);
      if (!l) continue;
      const giro = id === 'canhao' ? Math.atan2(l.x, l.z) : (sorte() - 0.5) * 0.9;
      B.at(xf(l.x, l.y, l.z, 0, giro, 0, s), () => faz(B));
    }
    B.build(M, g);
    return { group: g, usados, step: (t) => passos.forEach((f) => f(t)) };
  }
  const TEMAS = { pirata };
  /** Devolve { group, usados, step(t) } ou null, quando o habitat não tem objetos próprios. */
  const tema = (hb, M, village, uAgua, slug) => TEMAS[hb]?.(M, village, uAgua, slug) || null;
  /** Tira a relva de baixo das peças. */
  function capina(relva, usados) {
    const m = new THREE.Matrix4(),
      z = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < relva.count; i++) {
      relva.getMatrixAt(i, m);
      const x = m.elements[12],
        y = m.elements[14];
      if (usados.some((u) => Math.hypot(x - u.x, y - u.z) < u.r * 0.8)) relva.setMatrixAt(i, z);
    }
  }

  return { tema, capina };
}
