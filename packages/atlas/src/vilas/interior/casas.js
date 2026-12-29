// A vila: peças arredondadas que se encaixam. As tocas saem do morro; os chalés crescem empilhando.
import * as THREE from 'three';
import { Builder, knead, rbox, ball, cyl, torus, tube, xf, rng, lerp, noise, vigas } from '../kit.js';

export function fazCasas({ lugares, porte, terreno }) {
  const { inView } = lugares;
  const { P, K, S: SZ, CFG } = porte;
  const { LOTS, HILL, PATHS, pad, at, height, pathAt, waterDist, inside } = terreno;

  const WOOD = '#7a5236',
    WOOD_L = '#a77a4d',
    WOOD_D = '#4c3324',
    STONE = ['#b9ad98', '#a39683', '#cabda4', '#94897a'],
    MOSS = '#7c994f',
    BRASS = '#d9a441';
  const PLASTER = ['#ecd9b0', '#e3bd8c', '#dfa883', '#f0e4c8', '#c9cfa4', '#d8b39a'];
  const TOCA = {
    // cor de porta: identidade de cada lar
    claude: { door: '#cf6a45', wall: '#f0dfbd' },
    codex: { door: '#3f6f8f', wall: '#e9dcc4' },
    hermes: { door: '#d8a02f', wall: '#efdcb4' },
    antigravity: { door: '#7d68a8', wall: '#e8dccb' },
    l1a: { door: '#4f8052', wall: '#e3c59a' },
    l1d: { door: '#a8483d', wall: '#ecd9b4' },
    l2a: { door: '#5b8f86', wall: '#e8cfa6' },
    l3a: { door: '#b5693c', wall: '#f0e2c4' },
    l3b: { door: '#4a6a4c', wall: '#e6cda4' },
    pi: { door: '#5b8f86', wall: '#e8cfa6' },
    back1: { door: '#8d5a3a', wall: '#e3cda6' },
    back2: { door: '#5d7b94', wall: '#e8d6b4' },
  };

  function glassMat() {
    return new THREE.MeshStandardMaterial({
      color: '#4a5a55',
      roughness: 0.25,
      emissive: '#ffb14a',
      emissiveIntensity: 0,
      envMapIntensity: 0.9,
    });
  }
  function roundWindow(B, glass, x, y, z, r, ry = 0, frame = WOOD_D) {
    B.at(xf(x, y, z, 0, ry), () => {
      B.add('wood', torus(r, r * 0.2), frame, xf(0, 0, 0.03));
      B.add('wood', rbox(r * 2, r * 0.16, 0.05, 0.02), frame, xf(0, 0, 0.03));
      B.add('wood', rbox(r * 0.16, r * 2, 0.05, 0.02), frame, xf(0, 0, 0.03));
      B.add('clay', rbox(r * 2.3, r * 0.3, 0.16, 0.04), WOOD_L, xf(0, -r * 1.28, 0.07));
      for (let i = 0; i < 4; i++)
        B.add(
          'moss',
          knead(ball(r * 0.27, 1), 0.02, 9, i),
          ['#d9694f', '#e9b64c', '#7c994f', '#e8d9c0'][i],
          xf((i - 1.5) * r * 0.5, -r * 1.02, 0.1),
        );
    });
    const g = new THREE.CircleGeometry(r, 24);
    g.applyMatrix4(B.base.clone().multiply(xf(x, y, z + 0.015, 0, ry)));
    glass.push(g);
  }
  function roundDoor(B, r, color, glass) {
    // tábuas recortadas em círculo
    B.add('wood', cyl(r * 1.06, r * 1.06, 0.06, 36), WOOD_D, xf(0, r, 0, Math.PI / 2));
    const n = 7;
    for (let i = 0; i < n; i++) {
      const w = (2 * r) / n,
        x = -r + w * (i + 0.5),
        h = 2 * Math.sqrt(Math.max(0.01, r * r - (Math.abs(x) + w * 0.25) ** 2));
      B.add('clay', rbox(w * 0.9, h, 0.07, 0.022), color, xf(x, r, 0.05), 0.22);
    }
    B.add('wood', torus(r * 1.09, r * 0.13), WOOD, xf(0, r, 0.04));
    B.add('clay', ball(r * 0.1, 2), BRASS, xf(0, r, 0.13));
    B.add('clay', torus(r * 0.13, 0.015), BRASS, xf(0, r, 0.1));
    for (const s of [-1, 1])
      B.add(
        'clay',
        rbox(r * 0.72, 0.045, 0.03, 0.012),
        WOOD_D,
        xf(-r * 0.5, r + s * r * 0.45, 0.095, 0, 0, s * 0.05),
      );
  }
  function lantern(B, lights, x, y, z, h = 0.85) {
    B.add(
      'wood',
      tube(
        [
          [x, y, z],
          [x + 0.02, y + h * 0.6, z],
          [x + 0.06, y + h, z],
          [x + 0.2, y + h + 0.04, z],
        ],
        0.028,
        12,
        6,
      ),
      WOOD_D,
    );
    B.add('clay', cyl(0.02, 0.1, 0.07, 8), WOOD_D, xf(x + 0.2, y + h - 0.03, z));
    B.add('clay', cyl(0.07, 0.06, 0.02, 8), WOOD_D, xf(x + 0.2, y + h - 0.21, z));
    lights.push(new THREE.Vector3(x + 0.2, y + h - 0.13, z).applyMatrix4(B.base));
  }
  function chimney(B, x, y, z, s, lean, smoke) {
    B.at(xf(x, y, z, lean * 0.4, 0, lean, s), () => {
      for (let k = 0; k < 5; k++)
        for (let i = 0; i < 6; i++) {
          const a = ((i + (k % 2) / 2) / 6) * Math.PI * 2,
            R = 0.17 - k * 0.008;
          B.add(
            'stone',
            rbox(0.17, 0.15, 0.12, 0.04),
            STONE[(i * 3 + k) % 4],
            xf(Math.sin(a) * R, k * 0.14, Math.cos(a) * R, 0, a),
            0.2,
          );
        }
      B.add('clay', cyl(0.13, 0.1, 0.24, 14), '#c06a45', xf(0, 0.78, 0));
      B.add('clay', torus(0.13, 0.03), '#a9573a', xf(0, 0.9, 0, Math.PI / 2));
      smoke.push(new THREE.Vector3(0, 0.98, 0).applyMatrix4(B.base));
    });
  }
  function pot(B, x, z, c, s = 1) {
    B.add('clay', cyl(0.11 * s, 0.075 * s, 0.15 * s, 12), '#bd6b48', xf(x, 0.075 * s, z));
    B.add('moss', knead(ball(0.13 * s, 2), 0.05, 7, x * 9), MOSS, xf(x, 0.22 * s, z));
    for (let i = 0; i < 6; i++)
      B.add(
        'clay',
        ball(0.032 * s, 1),
        c,
        xf(x + Math.cos(i * 1.05) * 0.1 * s, 0.27 * s + (i % 2) * 0.05, z + Math.sin(i * 1.05) * 0.1 * s),
      );
  }

  function toca(B, l, out) {
    const t = TOCA[l.id],
      r = rng(l.phi * 7 + 900),
      glass = [],
      smoke = [],
      big = l.s > 1.05;
    B.at(xf(l.x, l.y, l.z, 0, l.a, 0, l.s), () => {
      const W = 1.36,
        H = 1.42,
        arch = (k) => {
          const s = new THREE.Shape();
          s.moveTo(-W * k, -0.4);
          for (let i = 0; i <= 30; i++) {
            const a = Math.PI * (1 - i / 30);
            s.lineTo(Math.cos(a) * W * k, Math.sin(a) * H * k);
          }
          s.lineTo(W * k, -0.4);
          return s;
        };
      B.add(
        'clay',
        knead(
          new THREE.ExtrudeGeometry(arch(1), {
            depth: 0.24,
            bevelEnabled: true,
            bevelSize: 0.05,
            bevelThickness: 0.05,
            bevelSegments: 3,
            curveSegments: 8,
          }),
          0.03,
          3,
          l.phi,
        ),
        t.wall,
        xf(0, 0, -0.42),
      );
      // cúpula de relva que se funde à encosta
      const dome = knead(new THREE.SphereGeometry(1, 44, 26), 0.05, 2.4, l.phi);
      const p = dome.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) p.setZ(i, p.getZ(i) * 0.06);
      dome.computeVertexNormals();
      B.add('moss', dome, '#7d9b52', xf(0, -0.1, -0.24, 0, 0, 0, [W * 1.26, H * 1.27, 2.1]), 0.05);
      // beiral de musgo: franja irregular sobre a fachada
      for (let i = 0; i <= 30; i++) {
        const a = Math.PI * (0.02 + (0.96 * i) / 30),
          q = 0.13 + r() * 0.08;
        B.add(
          'moss',
          knead(ball(q, 2), 0.07, 6, i + l.phi),
          ['#7d9b52', '#8fac5b', '#698a49', '#a3a654'][(r() * 4) | 0],
          xf(Math.cos(a) * W * 1.09, Math.sin(a) * H * 1.1, -0.06 + r() * 0.07, 0, 0, 0, [1.15, 0.9, 1]),
        );
      }
      // pedras do arco
      for (let i = 0; i <= 18; i++) {
        const a = Math.PI * (i / 18);
        B.add(
          'stone',
          knead(rbox(0.19, 0.24, 0.16, 0.055), 0.03, 5, i),
          STONE[(r() * 4) | 0],
          xf(
            Math.cos(a) * W * 0.95,
            Math.sin(a) * H * 0.95 + 0.02,
            -0.07,
            0,
            0,
            a - Math.PI / 2 + (r() - 0.5) * 0.15,
          ),
          0.18,
        );
      }
      const dx = big ? -0.22 : 0,
        dr = 0.5;
      B.at(xf(dx, 0.02, -0.1), () => roundDoor(B, dr, t.door));
      roundWindow(B, glass, big ? 0.72 : 0.86, 0.72, -0.11, big ? 0.24 : 0.17, 0, WOOD);
      if (!big) roundWindow(B, glass, -0.86, 0.72, -0.11, 0.17, 0, WOOD);
      else
        B.at(xf(-0.99, 0.62, -0.1), () => {
          B.add('wood', rbox(0.16, 0.24, 0.12, 0.03), WOOD_L);
          B.add('clay', rbox(0.2, 0.04, 0.16, 0.02), t.door, xf(0, 0.14, 0));
        });
      // soleira, degraus e chão de seixos
      B.add('stone', knead(rbox(1.0, 0.09, 0.3, 0.04), 0.03, 4, l.phi), STONE[2], xf(dx, 0.03, 0.1));
      for (let i = 0; i < 9; i++)
        B.add(
          'stone',
          knead(cyl(0.13 + r() * 0.07, 0.15, 0.06, 9), 0.04, 5, i),
          STONE[(r() * 4) | 0],
          xf(dx + (r() - 0.5) * 0.62, 0.025, 0.36 + i * 0.105, 0, r() * 3),
          0.2,
        );
      chimney(B, r() > 0.5 ? 0.62 : -0.62, H * 0.98, -0.85, 0.95, (r() - 0.5) * 0.34, smoke);
      pot(B, dx - 0.72, 0.12, ['#e2705a', '#efc15a', '#d98fb0'][(r() * 3) | 0], 1.05);
      if (r() > 0.4) pot(B, 1.12, 0.16, ['#e9e0cc', '#e2705a', '#8fa5d8'][(r() * 3) | 0], 0.85);
      lantern(B, out.lanterns, -1.36, 0, 0.32, 0.92);
      // cercado baixo, sempre torto
      for (const sx of [-1, 1])
        for (let i = 0; i < 4; i++) {
          const a = 0.35 + i * 0.27,
            x = sx * 1.86 * Math.cos(a - 0.35),
            z = 0.25 + 1.5 * Math.sin(a - 0.35),
            y = height(at(l, x * l.s, z * l.s).x, at(l, x * l.s, z * l.s).z) - l.y;
          B.add(
            'wood',
            knead(rbox(0.07, 0.42, 0.06, 0.025), 0.02, 6, i),
            WOOD_L,
            xf(x, y / l.s + 0.16, z, (r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2),
          );
        }
    });
    out.homes[l.id] = { glass, smoke: smoke[0] };
  }

  function thatch(rad, h, seed) {
    // palha: perfil côncavo, pico torto
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      pts.push(new THREE.Vector2(rad * (Math.pow(1 - t, 1.55) * 0.96 + 0.04 * (1 - t)), t * h));
    }
    pts.unshift(new THREE.Vector2(rad * 0.86, -0.1), new THREE.Vector2(rad * 1.0, -0.06));
    const g = knead(new THREE.LatheGeometry(pts, 40), 0.08, 3.2, seed),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i),
        k = Math.max(0, y / h);
      p.setX(i, p.getX(i) + k * k * 0.2 * Math.sin(seed));
      p.setZ(i, p.getZ(i) + k * k * 0.16 * Math.cos(seed));
    }
    g.computeVertexNormals();
    return g;
  }
  function chale(B, p, floors, seed, out) {
    const r = rng(seed),
      glass = [],
      smoke = [];
    let y = 0;
    B.at(xf(p.x, p.y, p.z, 0, p.rot, 0, 1.02), () => {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        B.add(
          'stone',
          knead(ball(0.17, 2), 0.05, 5, i),
          STONE[i % 4],
          xf(Math.cos(a) * 0.82, 0.05, Math.sin(a) * 0.82, 0, a, 0, [1.1, 0.9, 0.8]),
          0.2,
        );
      }
      for (let f = 0; f < floors; f++) {
        const R = 0.84 - f * 0.05,
          h = f ? 0.86 : 1.08,
          ox = f ? (r() - 0.5) * 0.22 : 0,
          oz = f ? 0.06 : 0;
        B.at(xf(ox, y, oz, 0, f ? (r() - 0.5) * 0.7 : 0), () => {
          B.add(
            'clay',
            knead(
              new THREE.LatheGeometry(
                [
                  [0, 0],
                  [R * 0.96, 0],
                  [R * 1.04, 0.1],
                  [R, h * 0.5],
                  [R * 1.03, h - 0.08],
                  [R * 0.9, h],
                  [0, h],
                ].map((q) => new THREE.Vector2(...q)),
                36,
              ),
              0.05,
              2,
              seed + f,
            ),
            PLASTER[(seed + f * 2) % PLASTER.length],
          );
          if (f) {
            B.add('wood', torus(R * 1.05, 0.055), WOOD, xf(0, 0.03, 0, Math.PI / 2));
            for (let i = 0; i < 12; i++) {
              const a = (i / 12) * 6.283;
              B.add(
                'wood',
                rbox(0.1, 0.1, 0.2, 0.03),
                WOOD,
                xf(Math.sin(a) * R * 1.04, -0.04, Math.cos(a) * R * 1.04, 0, a),
              );
            }
          }
          for (let i = 0; i < 7; i++) {
            const a = (i / 7) * 6.283 + 0.45;
            B.add(
              'wood',
              knead(rbox(0.09, h * 0.95, 0.07, 0.03), 0.02, 5, i),
              WOOD,
              xf(Math.sin(a) * R * 1.02, h / 2, Math.cos(a) * R * 1.02, 0, a, (r() - 0.5) * 0.12),
            );
          }
          if (!f) {
            B.at(xf(0, 0.05, R * 1.02), () =>
              roundDoor(B, 0.38, ['#4f8052', '#b3503f', '#3f6f8f', '#d8a02f'][seed % 4]),
            );
            roundWindow(B, glass, Math.sin(1.05) * R * 1.03, 0.6, Math.cos(1.05) * R * 1.03, 0.16, 1.05);
            roundWindow(B, glass, Math.sin(-1.05) * R * 1.03, 0.6, Math.cos(-1.05) * R * 1.03, 0.16, -1.05);
          } else roundWindow(B, glass, 0, h * 0.52, R * 1.04, 0.19);
        });
        y += h;
      }
      B.add('moss', thatch(1.2, 1.35, seed), ['#c29a55', '#b98d4c', '#a98b52'][seed % 3], xf(0, y - 0.04, 0));
      B.add('moss', torus(0.98, 0.07), '#8d6a3b', xf(0, y - 0.02, 0, Math.PI / 2));
      for (let i = 0; i < 6; i++)
        B.add(
          'moss',
          knead(ball(0.16, 2), 0.06, 6, i),
          '#7d9b52',
          xf(
            Math.cos(i * 1.3 + seed) * 0.75,
            y + 0.26,
            Math.sin(i * 1.3 + seed) * 0.75,
            0,
            0,
            0,
            [1.3, 0.45, 1.1],
          ),
        );
      chimney(B, 0.52, y + 0.28, -0.3, 0.85, -0.12, smoke);
      pot(B, 0.62, 1.0, '#e2705a', 0.9);
      lantern(B, out.lanterns, -0.75, 0, 0.98, 0.85);
    });
    out.glassDim.push(...glass);
  }

  function tree(B, x, z, s, tint, seed) {
    const r = rng(seed),
      y = height(x, z);
    B.at(xf(x, y - 0.05, z, 0, r() * 6, (r() - 0.5) * 0.12, s), () => {
      B.add(
        'wood',
        knead(
          tube(
            [
              [0, 0, 0],
              [0.05, 0.4, 0.02],
              [-0.03, 0.85, 0],
              [0.02, 1.2, 0],
            ],
            0.1,
            14,
            8,
          ),
          0.05,
          4,
          seed,
        ),
        WOOD_D,
      );
      const n = 5 + ((r() * 3) | 0);
      for (let i = 0; i < n; i++) {
        const a = i * 2.4,
          q = i ? 0.36 : 0,
          R = i ? 0.34 + r() * 0.16 : 0.52;
        B.add(
          'moss',
          knead(ball(R, 4), 0.13, 5.5, seed + i),
          tint[(r() * tint.length) | 0],
          xf(Math.cos(a) * q, 1.22 + (i ? (r() - 0.4) * 0.5 : 0.2), Math.sin(a) * q),
          0.12,
        );
      }
    });
  }
  function oldOak(B, out) {
    // o marco da vila: a árvore torta no topo
    const x = HILL.x + 0.2,
      z = HILL.z - 0.9,
      y = height(x, z) - 0.15,
      r = rng(77);
    B.at(xf(x, y, z), () => {
      B.add(
        'wood',
        knead(
          tube(
            [
              [0, -0.2, 0],
              [0.16, 0.6, 0.05],
              [-0.1, 1.3, 0],
              [0.12, 2.1, 0.05],
              [0.05, 2.7, 0],
            ],
            0.33,
            30,
            12,
          ),
          0.14,
          3,
          3,
        ),
        '#6a4a34',
      );
      const tips = [
        [-1.5, 2.9, 0.4],
        [1.6, 2.75, 0.3],
        [0.5, 3.6, -0.5],
        [-0.6, 3.55, -0.7],
        [0.9, 2.95, 1.0],
        [-0.7, 2.8, 1.15],
        [0.1, 3.1, -1.4],
      ];
      tips.forEach((t, i) =>
        B.add(
          'wood',
          knead(
            tube(
              [
                [0.02, 1.5 + (i % 3) * 0.2, 0],
                [t[0] * 0.35, 2.1, t[2] * 0.35],
                [t[0] * 0.8, t[1] - 0.35, t[2] * 0.8],
                t,
              ],
              0.13 - i * 0.004,
              16,
              8,
            ),
            0.06,
            4,
            i,
          ),
          '#6a4a34',
        ),
      );
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9;
        B.add(
          'wood',
          knead(
            tube(
              [
                [Math.cos(a) * 0.15, 0.4, Math.sin(a) * 0.15],
                [Math.cos(a) * 0.5, 0.12, Math.sin(a) * 0.5],
                [Math.cos(a) * 1.0, -0.12, Math.sin(a) * 1.0],
              ],
              0.11,
              10,
              7,
            ),
            0.05,
            5,
            i,
          ),
          '#6a4a34',
        );
      }
      const T = ['#6f8f45', '#87a14c', '#a9a64a', '#5e7f42', '#c08a45'];
      tips
        .concat([
          [0, 3.7, 0.1],
          [-1.0, 3.3, -0.1],
          [1.05, 3.35, -0.2],
          [0, 3.2, 0.9],
        ])
        .forEach((t, i) => {
          for (let k = 0; k < 3; k++)
            B.add(
              'moss',
              knead(ball(0.55 + r() * 0.3, 4), 0.2, 4.2, i * 3 + k),
              T[(r() * 5 * (r() > 0.3 ? 0.8 : 1)) | 0],
              xf(
                t[0] + (r() - 0.5) * 0.8,
                t[1] + (r() - 0.3) * 0.45,
                t[2] + (r() - 0.5) * 0.8,
                0,
                0,
                0,
                [1.05, 0.8, 1.05],
              ),
              0.12,
            );
        });
      for (const [px, py, pz] of [
        [-1.2, 2.35, 0.9],
        [1.35, 2.25, 0.8],
        [0.4, 2.4, 1.35],
      ]) {
        B.add('wood', cyl(0.012, 0.012, 0.5, 5), WOOD_D, xf(px, py + 0.25, pz));
        B.add('clay', cyl(0.02, 0.1, 0.07, 8), WOOD_D, xf(px, py + 0.02, pz));
        out.lanterns.push(new THREE.Vector3(px, py - 0.08, pz).applyMatrix4(B.base));
      }
      for (const sx of [-0.2, 0.2])
        B.add('wood', cyl(0.014, 0.014, 1.75, 5), WOOD_L, xf(1.1 + sx, 1.4, 0.55));
      B.add('wood', rbox(0.52, 0.05, 0.2, 0.02), WOOD_L, xf(1.1, 0.53, 0.55));
    });
  }

  function landmark(B, out) {
    // vilas pequenas: uma árvore de copa larga atrás da toca, com lanterna
    const x = HILL.x + 0.2,
      z = HILL.z - 0.9 * K;
    tree(B, x, z, P === 2 ? 1.75 : 1.45, ['#6f8f45', '#87a14c', '#a9a64a'], 77);
    B.at(xf(x + 0.75, height(x, z) + 1.35, z + 0.75), () => {
      B.add('wood', cyl(0.012, 0.012, 0.5, 5), WOOD_D, xf(0, 0.25, 0));
      B.add('clay', cyl(0.02, 0.1, 0.07, 8), WOOD_D);
      out.lanterns.push(new THREE.Vector3(0, -0.1, 0).applyMatrix4(B.base));
    });
  }
  function marco(B) {
    // projeto sem história ainda: uma pedra marcada numa colina
    const x = HILL.x,
      z = HILL.z,
      y = height(x, z);
    B.at(xf(x, y, z, 0.03, 0.12, -0.05), () => {
      B.add('stone', knead(rbox(0.8, 1.5, 0.42, 0.16), 0.09, 2.4, 4), STONE[2], xf(0, 0.6, 0));
      B.add('clay', torus(0.2, 0.028), '#7a6a55', xf(0, 0.86, 0.22));
      B.add('clay', ball(0.05, 1), BRASS, xf(0, 0.86, 0.23));
      for (let i = 0; i < 9; i++) {
        const a = i * 0.7;
        B.add(
          'stone',
          knead(ball(0.14 + (i % 3) * 0.04, 2), 0.05, 5, i),
          STONE[i % 4],
          xf(Math.cos(a) * 0.72, 0.02, Math.sin(a) * 0.55),
        );
      }
      B.add('moss', knead(ball(0.24, 2), 0.06, 6, 2), MOSS, xf(-0.2, 1.33, 0, 0, 0, 0, [1.4, 0.45, 1]));
    });
  }
  /** Obra em aberto: uma viga empilhada por tarefa aberta. */
  const obraAt = () => {
    const [x, z] = [
      [-1.5, 1.05],
      [-4.35, 0.9],
      [-5.35, 3.6],
      [4.35, 7.95],
      [5.0, 9.1],
    ][P];
    return { x, z, y: height(x, z) };
  };
  function buildVillage(materials) {
    const B = new Builder(),
      group = new THREE.Group(),
      out = { homes: {}, lanterns: [], glassDim: [], group },
      r = rng(31);
    LOTS.forEach((l) => toca(B, l, out));
    if (P >= 3) {
      chale(B, pad.chale1, 2, 5, out);
      if (pad.chale2) chale(B, pad.chale2, 1, 2, out);
      chale(B, pad.torre, P === 4 ? 3 : 2, 7, out);
      oldOak(B, out);
    } else if (P) landmark(B, out);
    else marco(B);

    // moinho: gira enquanto houver alguém trabalhando
    const m = pad.moinho;
    if (m) {
      B.at(xf(m.x, m.y, m.z, 0, m.rot), () => {
        B.add('stone', knead(cyl(0.82, 1.0, 0.7, 28), 0.07, 4, 2), STONE[0], xf(0, 0.25, 0));
        B.add('clay', knead(cyl(0.56, 0.84, 1.9, 28), 0.05, 2, 9), '#eedfbe', xf(0, 1.5, 0));
        B.add('moss', thatch(0.86, 1.0, 3), '#b98d4c', xf(0, 2.4, 0));
        B.at(xf(0, 0.12, 0.96, -0.1), () => roundDoor(B, 0.4, '#5b8f86'));
        roundWindow(B, out.glassDim, 0, 1.55, 0.74, 0.17);
        B.add('wood', cyl(0.07, 0.07, 0.5, 10), WOOD_D, xf(0, 2.3, 0.72, Math.PI / 2));
      });
      const S = new Builder();
      for (let i = 0; i < 4; i++)
        S.at(xf(0, 0, 0, 0, 0, (i * Math.PI) / 2 + 0.3), () => {
          S.add('wood', rbox(0.07, 1.6, 0.05, 0.02), WOOD, xf(0, 0.8, 0));
          S.add(
            'clay',
            knead(rbox(0.36, 1.12, 0.03, 0.012), 0.03, 3, i),
            '#efe3c8',
            xf(0.2, 0.98, 0.01, 0, 0.16),
          );
          for (let k = 0; k < 4; k++)
            S.add('wood', rbox(0.42, 0.025, 0.045, 0.01), WOOD, xf(0.19, 0.5 + k * 0.32, 0.02, 0, 0.16));
        });
      S.add('wood', ball(0.13, 2), WOOD_D);
      const sails = new THREE.Group();
      S.build(materials, sails);
      sails.position.set(m.x + Math.sin(m.rot) * 1.0, m.y + 2.3, m.z + Math.cos(m.rot) * 1.0);
      sails.rotation.y = m.rot;
      const spin = new THREE.Group();
      while (sails.children.length) spin.add(sails.children[0]);
      sails.add(spin);
      group.add(sails);
      out.sails = spin;
    }

    // horta
    const h = pad.horta;
    if (h)
      B.at(xf(h.x, h.y, h.z, 0, 0.25), () => {
        for (let i = 0; i < 4; i++) {
          B.add(
            'stone',
            knead(rbox(2.1, 0.16, 0.32, 0.08), 0.06, 4, i),
            '#6b4a34',
            xf(0, 0.05, -0.75 + i * 0.5),
          );
          for (let k = 0; k < 7; k++) {
            const x = -0.88 + k * 0.29 + (r() - 0.5) * 0.05,
              z = -0.75 + i * 0.5;
            if (i % 2) {
              B.add(
                'moss',
                knead(ball(0.12, 2), 0.09, 9, k + i * 9),
                '#94b45c',
                xf(x, 0.2, z, 0, 0, 0, [1, 0.75, 1]),
              );
              B.add('moss', ball(0.065, 1), '#c5d58a', xf(x, 0.26, z));
            } else if (i)
              B.add(
                'clay',
                knead(ball(0.11, 2), 0.04, 6, k),
                '#d97b35',
                xf(x, 0.19, z, 0, 0, 0, [1.15, 0.8, 1.15]),
              );
            else B.add('moss', new THREE.ConeGeometry(0.07, 0.3, 6), '#7fa04d', xf(x, 0.27, z));
          }
        }
        B.add('wood', rbox(0.05, 1.1, 0.05, 0.02), WOOD, xf(-1.42, 0.5, 0));
        B.add('wood', rbox(0.8, 0.05, 0.05, 0.02), WOOD, xf(-1.42, 0.78, 0));
        B.add('clay', knead(rbox(0.36, 0.42, 0.16, 0.06), 0.04, 5, 2), '#b3503f', xf(-1.42, 0.68, 0));
        B.add('clay', ball(0.14, 2), '#ead2a0', xf(-1.42, 1.05, 0));
        B.add('moss', cyl(0.02, 0.24, 0.2, 14), '#c29a55', xf(-1.42, 1.2, 0, 0, 0, 0.15));
      });

    // praça: bancos, fogueira e tapetes de palha dos ociosos
    const p = pad.praca || { x: 0, y: 0, z: 0 };
    if (pad.praca)
      B.at(xf(p.x, p.y, p.z), () => {
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * 6.283;
          B.add(
            'stone',
            knead(ball(0.12, 2), 0.05, 6, i),
            STONE[i % 4],
            xf(Math.cos(a) * 0.4, 0.04, Math.sin(a) * 0.4),
          );
        }
        for (let i = 0; i < 4; i++)
          B.add('wood', cyl(0.055, 0.06, 0.62, 8), WOOD_D, xf(0, 0.14, 0, 1.15, i * 0.79, 0));
      });
    out.fire = new THREE.Vector3(p.x, p.y + 0.2, p.z);

    // ponte arqueada
    if (P >= 3)
      B.at(xf(8.1 * K, 0.78, 7.05 * K, 0, 1.35), () => {
        for (let i = 0; i < 11; i++) {
          const t = (i / 10) * 2 - 1;
          B.add(
            'wood',
            knead(rbox(0.86, 0.07, 0.19, 0.025), 0.02, 5, i),
            WOOD_L,
            xf(0, 0.28 * (1 - t * t), t * 1.05, t * 0.5),
            0.25,
          );
        }
        for (const s of [-1, 1]) {
          B.add(
            'wood',
            tube(
              [
                [s * 0.42, 0.25, -1.1],
                [s * 0.42, 0.68, 0],
                [s * 0.42, 0.25, 1.1],
              ],
              0.035,
              16,
              6,
            ),
            WOOD,
          );
          for (const t of [-0.75, 0, 0.75])
            B.add(
              'wood',
              rbox(0.06, 0.46, 0.06, 0.02),
              WOOD,
              xf(s * 0.42, 0.24 + 0.22 * (1 - t * t), t * 1.05),
            );
        }
      });

    // barris, cogumelos, pedras
    for (const [x, z] of P >= 3
      ? [
          [-7.9 * K, 5.6 * K],
          [-7.6 * K, 5.25 * K],
          [9.0 * K, 2.7 * K],
        ]
      : []) {
      const y = height(x, z);
      B.add(
        'wood',
        knead(
          new THREE.LatheGeometry(
            [
              [0, 0],
              [0.17, 0],
              [0.22, 0.2],
              [0.17, 0.42],
              [0, 0.42],
            ].map((q) => new THREE.Vector2(...q)),
            16,
          ),
          0.01,
          5,
          1,
        ),
        WOOD_L,
        xf(x, y, z),
      );
      for (const k of [0.1, 0.32]) B.add('clay', torus(0.21, 0.018), WOOD_D, xf(x, y + k, z, Math.PI / 2));
    }
    for (let i = 0, t = 0; i < SZ.musgo && t < 900; t++) {
      const x = (r() - 0.5) * 25 * K,
        z = (r() - 0.5) * 21 * K;
      if (
        inside(x, z) > 0.93 ||
        waterDist(x, z) < 0.3 ||
        pathAt(x, z)[0] < 0.6 ||
        LOTS.some((l) => Math.hypot(x - l.x, z - l.z) < 2.1)
      )
        continue;
      const y = height(x, z),
        s = 0.6 + r() * 0.8;
      if (i++ % 2) {
        B.add('clay', cyl(0.035 * s, 0.05 * s, 0.16 * s, 8), '#efe2c8', xf(x, y + 0.07 * s, z));
        B.add(
          'clay',
          new THREE.SphereGeometry(0.13 * s, 16, 8, 0, 6.3, 0, 1.6),
          '#c4533e',
          xf(x, y + 0.13 * s, z),
        );
        for (let k = 0; k < 4; k++)
          B.add(
            'clay',
            ball(0.018 * s, 1),
            '#f6ecd8',
            xf(x + Math.cos(k * 1.6) * 0.07 * s, y + 0.235 * s, z + Math.sin(k * 1.6) * 0.07 * s),
          );
      } else
        B.add(
          'stone',
          knead(ball(0.28 * s, 3), 0.14, 3, i),
          STONE[i % 4],
          xf(x, y + 0.06, z, 0, r() * 6, 0, [1.2, 0.75, 1]),
        );
    }

    // pedras de passagem nas trilhas íngremes
    for (const k of P >= 3 ? ['subida', 'alto'] : [])
      PATHS[k].forEach((q, i) => {
        if (i % 3) return;
        const a = r() * 0.4;
        B.add(
          'stone',
          knead(rbox(0.52, 0.12, 0.34, 0.06), 0.05, 4, i),
          STONE[i % 4],
          xf(q.x, height(q.x, q.z) + 0.01, q.z, 0, Math.atan2(q.x - HILL.x, q.z - HILL.z) + Math.PI / 2 + a),
          0.2,
        );
      });
    // barrancos vestidos: hera pendente, raízes, pedras e flores nas paredes de terra
    for (let i = 0, t = 0; i < SZ.hera && t < 26000; t++) {
      const a = ((r() * 260 - 130) * Math.PI) / 180,
        d = ((2 + r() * 7) * SZ.w) / 6,
        x = HILL.x + Math.sin(a) * d,
        z = HILL.z + Math.cos(a) * d,
        y = height(x, z),
        y2 = height(x + Math.sin(a) * 0.16, z + Math.cos(a) * 0.16);
      if (
        (y - y2) / 0.16 < 1.25 ||
        LOTS.some((l) => {
          const v = (x - l.x) * l.dz - (z - l.z) * l.dx,
            k = (x - l.x) * l.dx + (z - l.z) * l.dz;
          return Math.abs(v) < 1.75 * l.s && k > -2.4 && k < 1.6;
        })
      )
        continue;
      i++;
      const top = height(x - Math.sin(a) * 0.4, z - Math.cos(a) * 0.4) - y < 0.35,
        q = r();
      B.at(xf(x, y, z, 0, a), () => {
        if (top || q < 0.42) {
          const n = 2 + ((r() * 4) | 0);
          for (let k = 0; k < n; k++)
            B.add(
              'moss',
              knead(ball(0.17 - k * 0.018, 1), 0.07, 7, i + k),
              ['#7d9b52', '#698a49', '#93ab58', '#587a45'][(r() * 4) | 0],
              xf((r() - 0.5) * 0.2, 0.08 - k * 0.17, 0.02 + k * 0.05, 0, 0, 0, [1.1, 0.95, 0.6]),
            );
          if (q < 0.12)
            for (let k = 0; k < 4; k++)
              B.add(
                'clay',
                ball(0.035, 1),
                ['#e9b64c', '#e2705a', '#f4ead6'][i % 3],
                xf((r() - 0.5) * 0.3, 0.05 - r() * 0.3, 0.16),
              );
        } else if (q < 0.78)
          B.add(
            'stone',
            knead(ball(0.14 + r() * 0.15, 1), 0.1, 4, i),
            STONE[i % 4],
            xf(0, 0, 0, 0, 0, r(), [1.25, 0.85, 0.7]),
            0.2,
          );
        else
          B.add(
            'wood',
            knead(
              tube(
                [
                  [0, 0.3, -0.12],
                  [0.06, 0.12, 0.08],
                  [-0.05, -0.12, 0.1],
                  [0.1, -0.36, 0.02],
                ],
                0.028,
                10,
                5,
              ),
              0.02,
              6,
              i,
            ),
            WOOD_D,
          );
      });
    }
    // lanternas de trilha
    for (const [k, i] of [
      ['entrada', 8],
      ['entrada', 40],
      ['praca', 22],
      ['torre', 14],
      ['meio', 13],
      ['alto', 60],
    ]) {
      if (!PATHS[k]) continue;
      const q = PATHS[k][i],
        x = q.x + 0.55,
        z = q.z + 0.3;
      lantern(B, out.lanterns, x, height(x, z) - 0.05, z, 0.95);
    }

    // bosque: nas bordas e atrás, para não tapar as portas
    const G = [
      ['#66874a', '#7d9b52', '#587a45'],
      ['#8fa552', '#a7a950', '#7d9b52'],
      ['#c79247', '#b9793c', '#d3a853'],
      ['#5d8260', '#739a6c', '#4c7050'],
    ];
    let n = 0;
    out.trees = [];
    for (let t = 0; t < 2500 && n < SZ.trees; t++) {
      const x = (r() - 0.5) * 26 * K,
        z = (r() - 0.5) * 22.5 * K,
        q = inside(x, z);
      if (
        q > 0.93 ||
        waterDist(x, z) < 1.15 ||
        (z > 3 * K && x > 5 * K) ||
        pathAt(x, z)[0] < 0.95 ||
        (z > 1.5 * K && q < 0.7) ||
        Math.hypot(x - HILL.x, z - HILL.z) < 2.6 * K ||
        (P >= 3 && Math.hypot(x + 6.4 * K, z + 5.6 * K) < 2.1)
      )
        continue;
      if (
        LOTS.some((l) => {
          const u = (x - l.x) * l.dx + (z - l.z) * l.dz,
            v = (x - l.x) * l.dz - (z - l.z) * l.dx;
          return Math.abs(v) < 2 && u > -2.6 && u < 4;
        })
      )
        continue;
      if (
        Object.values(pad).some((d) => Math.hypot(x - d.x, z - d.z) < d.r + 0.75) ||
        out.trees.some((d) => Math.hypot(x - d.x, z - d.z) < 1.25)
      )
        continue;
      if (z > 4 * K && Math.abs(x) < 6.2 * K) continue;
      const s = 0.75 + r() * 0.65;
      const hide = inView(x, z);
      n++;
      if (!hide) tree(B, x, z, s, G[(noise(x * 0.3, 4, z * 0.3) * 2.6 + 2) | 0] || G[0], 99 + n);
      out.trees.push({ x, z, r: hide ? 1e-3 : 0.75 * s, k: 0.4 });
    }
    if (P >= 3) {
      out.homes.pi = out.homes.l2a;
      delete out.homes.l2a;
    } // a toca azul-esverdeada é do Pi
    if (CFG.open) {
      const o = obraAt();
      B.at(xf(o.x, o.y, o.z, 0, 0.35), () => {
        vigas(CFG.open).forEach((m, i) =>
          B.add('wood', knead(rbox(1.0, 0.12, 0.13, 0.035), 0.02, 4, i), i % 3 ? WOOD_L : '#c79b66', m, 0.2),
        );
        const top = 0.1 + Math.ceil(Math.min(24, CFG.open) / 2) * 0.125;
        B.add(
          'wood',
          knead(cyl(0.03, 0.035, top + 0.75, 7), 0.01, 5, 1),
          WOOD_D,
          xf(0.62, (top + 0.75) / 2, 0.62),
        );
        B.add('clay', knead(rbox(0.36, 0.22, 0.025, 0.01), 0.03, 5, 3), '#b3503f', xf(0.8, top + 0.6, 0.62));
      });
    }
    B.build(materials, group);
    return out;
  }
  /** Zonas onde não nasce relva, e onde o chão escurece pelo contato. */
  const blocked = () => [
    ...LOTS.flatMap((l) => [
      { ...at(l, 0, -0.6), r: 1.75 * l.s },
      { ...at(l, 0, 0.8), r: 1.45 * l.s },
    ]),
    ...Object.values(pad).map((p) => ({ x: p.x, z: p.z, r: p.r * 0.95 })),
  ];
  const shades = (trees) => [
    ...LOTS.map((l) => ({ ...at(l, 0, 0.05), r: 0.95 * l.s, k: 0.35 })),
    ...['chale1', 'chale2', 'torre', 'moinho']
      .filter((k) => pad[k])
      .map((k) => ({ x: pad[k].x, z: pad[k].z, r: 1, k: 0.5 })),
    { x: HILL.x + 0.2, z: HILL.z - 0.9 * (P >= 3 ? 1 : K), r: P ? 1.1 : 0.7, k: 0.4 },
    ...trees,
  ];

  return { glassMat, obraAt, buildVillage, blocked, shades };
}
