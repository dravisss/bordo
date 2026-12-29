// Bonecos de argila animados quadro a quadro. Movimento é informação: só trabalha quem está trabalhando.
import * as THREE from 'three';
import { Builder, paint, knead, rbox, ball, cyl, torus, tube, xf, smooth, lerp } from '../kit.js';

export function fazMascotes({ terreno }) {
  const { lot, at, height, pad, TRACK } = terreno;

  const HARNESSES = {
    claude: { name: 'Claude', color: '#cf6a45', work: 'martelando na bancada' },
    codex: { name: 'Codex', color: '#4b86a8', work: 'serrando tábuas' },
    hermes: { name: 'Hermes', color: '#d8a02f', work: 'levando encomendas' },
    antigravity: { name: 'Antigravity', color: '#8a75b8', work: 'erguendo pedras no ar' },
    pi: { name: 'Pi', color: '#4f9c84', work: 'traçando círculos' },
  };
  const STATES = { work: 'Trabalhando', rest: 'Descansando', idle: 'Ocioso', limit: 'No limite' };
  const INK = '#2b2320',
    CREAM = '#f7ead0';

  function bone(parent, mats, x, y, z, fn) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const B = new Builder();
    fn(B);
    B.build(mats, g);
    parent.add(g);
    return g;
  }
  const P = 'puppet';
  function eyes(body, mats, dx, y, z, r = 0.05) {
    const open = bone(body, mats, 0, y, z, (B) => {
      for (const s of [-1, 1]) {
        B.add(P, ball(r, 2), INK, xf(s * dx, 0, 0, 0, 0, 0, [0.85, 1.25, 0.6]), 0);
        B.add(P, ball(r * 0.3, 1), '#ffffff', xf(s * dx + r * 0.25, r * 0.5, r * 0.5), 0);
      }
    });
    const shut = bone(body, mats, 0, y, z, (B) => {
      for (const s of [-1, 1])
        B.add(
          P,
          tube(
            [
              [s * dx - r, 0.01, 0],
              [s * dx, -r * 0.55, 0.012],
              [s * dx + r, 0.01, 0],
            ],
            0.013,
            8,
            5,
          ),
          INK,
          null,
          0,
        );
    });
    const dizzy = bone(body, mats, 0, y, z + 0.01, (B) => {
      for (const s of [-1, 1])
        for (const k of [-1, 1])
          B.add(P, rbox(r * 2.1, 0.022, 0.022, 0.01), INK, xf(s * dx, 0, 0, 0, 0, k * 0.78), 0);
    });
    return { open, shut, dizzy };
  }
  const limb = (g, m, x, y, z, c, len = 0.2, r = 0.055, hand = c) =>
    bone(g, m, x, y, z, (B) => {
      B.add(P, knead(new THREE.CapsuleGeometry(r, len, 5, 10), 0.01, 8, x), c, xf(0, -len / 2, 0));
      B.add(P, ball(r * 1.3, 2), hand, xf(0, -len - r * 0.6, 0.01));
    });

  const BUILD = {
    claude(g, m) {
      // pãozinho de terracota, quatro patas e uma fagulha na cabeça
      const c = '#d5734c',
        d = '#b65a38';
      const body = bone(g, m, 0, 0.2, 0, (B) => {
        B.add(P, knead(rbox(0.66, 0.5, 0.46, 0.17), 0.03, 4, 2), c, xf(0, 0.25, 0), 0);
        B.add(P, ball(0.06, 2), '#eb9c7c', xf(-0.24, 0.2, 0.215, 0, 0, 0, [1.2, 0.7, 0.4]));
        B.add(P, ball(0.06, 2), '#eb9c7c', xf(0.24, 0.2, 0.215, 0, 0, 0, [1.2, 0.7, 0.4]));
      });
      const hat = bone(body, m, 0, 0.52, 0, (B) => {
        for (let i = 0; i < 8; i++)
          B.add(
            P,
            new THREE.CapsuleGeometry(0.024, 0.13, 4, 7),
            '#f2c069',
            xf(Math.sin(i * 0.785) * 0.085, 0.13 + Math.cos(i * 0.785) * 0.085, 0, 0, 0, -i * 0.785),
            0,
          );
        B.add(P, cyl(0.018, 0.022, 0.1, 7), d, xf(0, 0, 0));
      });
      const legs = [
        [-0.22, 0.12],
        [0.22, 0.12],
        [-0.22, -0.12],
        [0.22, -0.12],
      ].map(([x, z]) =>
        bone(g, m, x, 0.24, z, (B) =>
          B.add(P, new THREE.CapsuleGeometry(0.065, 0.12, 5, 10), d, xf(0, -0.12, 0)),
        ),
      );
      return {
        body,
        hat,
        legs,
        armL: limb(body, m, -0.36, 0.3, 0.03, c, 0.14, 0.06),
        armR: limb(body, m, 0.36, 0.3, 0.03, c, 0.14, 0.06),
        eyes: eyes(body, m, 0.13, 0.31, 0.232, 0.05),
      };
    },
    codex(g, m) {
      // nuvem de argila azul com avental e um prompt no peito
      const c = '#8fbdd3',
        d = '#4b7f9d';
      const body = bone(g, m, 0, 0.2, 0, (B) => {
        [
          [0, 0.3, 0, 0.29],
          [-0.22, 0.24, 0, 0.19],
          [0.22, 0.24, 0, 0.19],
          [-0.13, 0.5, -0.02, 0.18],
          [0.14, 0.53, -0.02, 0.17],
          [0, 0.16, 0, 0.23],
        ].forEach(([x, y, z, r], i) => B.add(P, knead(ball(r, 4), 0.02, 5, i), c, xf(x, y, z), 0.03));
        B.add(P, knead(rbox(0.34, 0.26, 0.08, 0.04), 0.012, 5, 1), '#34566b', xf(0, 0.14, 0.24, -0.1));
        B.add(
          P,
          tube(
            [
              [-0.1, 0.2, 0.29],
              [-0.04, 0.155, 0.292],
              [-0.1, 0.11, 0.297],
            ],
            0.016,
            8,
            6,
          ),
          CREAM,
          null,
          0,
        );
        B.add(P, rbox(0.1, 0.026, 0.02, 0.01), CREAM, xf(0.06, 0.105, 0.298), 0);
      });
      const hat = bone(body, m, 0.16, 0.6, 0.1, (B) =>
        B.add(P, cyl(0.022, 0.022, 0.26, 8), '#e5b04c', xf(0, 0, 0, 0.3, 0, 1.2)),
      );
      const legs = [-0.12, 0.12].map((x) =>
        bone(g, m, x, 0.22, 0, (B) => {
          B.add(P, new THREE.CapsuleGeometry(0.055, 0.1, 5, 10), d, xf(0, -0.09, 0));
          B.add(P, ball(0.075, 2), d, xf(0, -0.17, 0.03, 0, 0, 0, [1, 0.6, 1.3]));
        }),
      );
      return {
        body,
        hat,
        legs,
        armL: limb(body, m, -0.34, 0.3, 0.05, c, 0.16),
        armR: limb(body, m, 0.34, 0.3, 0.05, c, 0.16),
        eyes: eyes(body, m, 0.1, 0.4, 0.262, 0.045),
      };
    },
    hermes(g, m) {
      // carteiro magro, elmo de asas, bolsa e sandálias aladas
      const skin = '#efc79a',
        gold = '#e0a93a',
        cape = '#b3503f';
      const wing = (B, s, x, y, z, k = 1) => {
        for (let i = 0; i < 3; i++)
          B.add(
            P,
            knead(ball(0.1 * k, 3), 0.015, 8, i),
            '#fbf3df',
            xf(
              x + s * (0.05 + i * 0.045) * k,
              y + (0.03 + i * 0.05) * k,
              z - 0.02 * i,
              0,
              0,
              s * (-0.7 + i * 0.18),
              [0.42, 1.25 - i * 0.16, 0.3],
            ),
            0.03,
          );
      };
      const body = bone(g, m, 0, 0.34, 0, (B) => {
        B.add(
          P,
          knead(
            new THREE.LatheGeometry(
              [
                [0, -0.06],
                [0.21, -0.04],
                [0.19, 0.08],
                [0.12, 0.3],
                [0, 0.32],
              ].map((q) => new THREE.Vector2(...q)),
              20,
            ),
            0.015,
            6,
            1,
          ),
          '#f3e2ba',
          null,
          0,
        );
        B.add(P, torus(0.165, 0.028), '#8a5a35', xf(0, 0.1, 0, Math.PI / 2));
        B.add(
          P,
          tube(
            [
              [-0.13, 0.28, 0.08],
              [0.02, 0.17, 0.17],
              [0.2, 0.02, 0.1],
            ],
            0.022,
            12,
            6,
          ),
          '#8a5a35',
        );
        B.add(P, knead(rbox(0.12, 0.2, 0.22, 0.05), 0.015, 5, 3), '#9c6a3f', xf(0.24, -0.01, 0.02));
        B.add(P, knead(ball(0.21, 4), 0.012, 5, 6), skin, xf(0, 0.48, 0), 0);
      });
      const hat = bone(body, m, 0, 0.55, 0, (B) => {
        B.add(P, new THREE.SphereGeometry(0.232, 24, 12, 0, 6.3, 0, 1.5), gold, xf(0, 0, -0.01, -0.12));
        B.add(P, torus(0.232, 0.03), '#c98c24', xf(0, 0.01, -0.01, Math.PI / 2 - 0.12));
        wing(B, -1, -0.21, 0.04, 0, 1.25);
        wing(B, 1, 0.21, 0.04, 0, 1.25);
      });
      const cloak = bone(body, m, 0, 0.3, -0.11, (B) =>
        B.add(P, knead(rbox(0.32, 0.38, 0.05, 0.022), 0.03, 6, 4), cape, xf(0, -0.18, -0.02, 0.14)),
      );
      const legs = [-0.09, 0.09].map((x, i) =>
        bone(g, m, x, 0.33, 0, (B) => {
          B.add(P, new THREE.CapsuleGeometry(0.045, 0.19, 5, 10), skin, xf(0, -0.13, 0));
          B.add(P, ball(0.066, 2), gold, xf(0, -0.28, 0.03, 0, 0, 0, [0.9, 0.6, 1.5]));
          wing(B, i ? 1 : -1, i ? 0.03 : -0.03, -0.25, -0.03, 0.62);
        }),
      );
      return {
        body,
        hat,
        cloak,
        legs,
        armL: limb(body, m, -0.18, 0.26, 0, skin, 0.16, 0.042),
        armR: limb(body, m, 0.18, 0.26, 0, skin, 0.16, 0.042),
        eyes: eyes(body, m, 0.075, 0.47, 0.196, 0.036),
      };
    },
    antigravity(g, m) {
      // gota lilás que nunca encosta no chão, com um anel de seixos em órbita
      const c = '#a893cf',
        d = '#7d68a8';
      const body = bone(g, m, 0, 0.4, 0, (B) => {
        B.add(
          P,
          knead(
            new THREE.LatheGeometry(
              [
                [0, -0.27],
                [0.06, -0.22],
                [0.17, -0.06],
                [0.265, 0.14],
                [0.25, 0.32],
                [0.14, 0.45],
                [0, 0.49],
              ].map((q) => new THREE.Vector2(...q)),
              30,
            ),
            0.022,
            4,
            2,
          ),
          c,
          null,
          0,
        );
        B.add(P, ball(0.045, 2), '#d9a6cb', xf(-0.16, 0.17, 0.2, 0, 0, 0, [1.2, 0.7, 0.5]));
        B.add(P, ball(0.045, 2), '#d9a6cb', xf(0.16, 0.17, 0.2, 0, 0, 0, [1.2, 0.7, 0.5]));
      });
      const hat = bone(body, m, 0, 0.47, 0, (B) => {
        B.add(
          P,
          tube(
            [
              [0, 0, 0],
              [0.02, 0.1, 0],
              [0.09, 0.17, 0],
            ],
            0.022,
            10,
            6,
          ),
          d,
        );
        B.add(P, ball(0.055, 2), '#f0c766', xf(0.11, 0.2, 0));
      });
      const ring = bone(body, m, 0, 0.07, 0, (B) => {
        B.add(P, torus(0.4, 0.018), '#e8d6a6', xf(0, 0, 0, Math.PI / 2));
        for (let i = 0; i < 5; i++) {
          const a = i * 1.257;
          B.add(
            'stone',
            knead(ball(0.05 + (i % 2) * 0.02, 2), 0.02, 9, i),
            '#cabda4',
            xf(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4),
          );
        }
      });
      return {
        body,
        hat,
        ring,
        legs: [],
        floats: true,
        armL: limb(body, m, -0.25, 0.2, 0.06, c, 0.1, 0.045),
        armR: limb(body, m, 0.25, 0.2, 0.06, c, 0.1, 0.045),
        eyes: eyes(body, m, 0.095, 0.24, 0.248, 0.045),
      };
    },
  };

  BUILD.pi = (g, m) => {
    // a própria letra: uma viga ondulada sobre duas pernas de compasso
    const c = '#74b89f',
      d = '#438a75';
    const body = bone(g, m, 0, 0.46, 0, (B) => {
      B.add(P, knead(rbox(0.8, 0.27, 0.32, 0.12), 0.03, 4, 5), c, xf(0.02, 0.13, 0), 0);
      B.add(P, knead(ball(0.12, 3), 0.015, 5, 2), c, xf(-0.4, 0.06, 0, 0, 0, 0.5, [0.95, 1.25, 1]), 0);
      B.add(P, ball(0.045, 2), '#e8a98c', xf(-0.2, 0.09, 0.15, 0, 0, 0, [1.2, 0.7, 0.4]));
      B.add(P, ball(0.045, 2), '#e8a98c', xf(0.24, 0.09, 0.15, 0, 0, 0, [1.2, 0.7, 0.4]));
    });
    const hat = bone(body, m, 0.04, 0.26, 0, (B) => {
      B.add(
        P,
        tube(
          [
            [0, -0.02, 0],
            [0.01, 0.07, 0],
            [-0.01, 0.14, 0],
          ],
          0.018,
          8,
          6,
        ),
        d,
      );
      for (const s of [-1, 1])
        B.add(
          P,
          knead(ball(0.08, 3), 0.01, 6, s),
          s > 0 ? '#e9b84c' : '#f2cd6e',
          xf(s * 0.075, 0.17, 0, 0, 0, s * 0.5, [1.25, 0.5, 0.7]),
        );
    });
    const legs = [-0.17, 0.19].map((x) =>
      bone(g, m, x, 0.5, 0, (B) => {
        B.add(P, new THREE.CapsuleGeometry(0.072, 0.28, 5, 12), d, xf(0, -0.2, 0));
        B.add(P, ball(0.088, 2), d, xf(0, -0.4, 0.025, 0, 0, 0, [1, 0.62, 1.25]));
      }),
    );
    return {
      body,
      hat,
      legs,
      armL: limb(body, m, -0.42, 0.13, 0.04, c, 0.11, 0.045),
      armR: limb(body, m, 0.42, 0.13, 0.04, c, 0.11, 0.045),
      eyes: eyes(body, m, 0.11, 0.17, 0.162, 0.045),
    };
  };

  function hourglass(mats) {
    const g = new THREE.Group();
    bone(g, mats, 0, 0, 0, (B) => {
      for (const y of [0.03, 0.75]) B.add('wood', cyl(0.24, 0.26, 0.07, 20), '#7a5236', xf(0, y, 0));
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + 0.5;
        B.add('wood', cyl(0.022, 0.022, 0.7, 8), '#a77a4d', xf(Math.cos(a) * 0.2, 0.39, Math.sin(a) * 0.2));
      }
    });
    const glass = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          [0.15, 0.07],
          [0.165, 0.18],
          [0.12, 0.3],
          [0.025, 0.39],
          [0.12, 0.48],
          [0.165, 0.6],
          [0.15, 0.71],
        ].map((q) => new THREE.Vector2(...q)),
        24,
      ),
      new THREE.MeshPhysicalMaterial({
        color: '#dff0ea',
        transparent: true,
        opacity: 0.28,
        roughness: 0.08,
        clearcoat: 1,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    g.add(glass);
    const sand = (x) => {
      const s = bone(g, mats, 0, x, 0, (B) =>
        B.add(P, new THREE.ConeGeometry(0.13, 0.26, 18), '#e6a83e', xf(0, 0.13, 0), 0),
      );
      return s;
    };
    const low = sand(0.075),
      up = sand(0.4);
    up.children[0].rotation.x = Math.PI;
    up.children[0].position.y = 0.26;
    const flow = bone(g, mats, 0, 0.08, 0, (B) =>
      B.add(P, cyl(0.009, 0.009, 0.31, 5), '#e6a83e', xf(0, 0.155, 0), 0),
    );
    return {
      g,
      set(left, t) {
        up.scale.setScalar(Math.max(0.05, Math.cbrt(left)));
        up.position.y = 0.4;
        low.scale.setScalar(Math.max(0.05, Math.cbrt(1 - left)));
        flow.scale.x = 1 + Math.sin(t * 9) * 0.3;
      },
    };
  }
  function zeds(mats) {
    return [0, 1, 2].map((i) => {
      const g = new THREE.Group();
      bone(g, mats, 0, 0, 0, (B) => {
        B.add(P, rbox(0.17, 0.038, 0.04, 0.015), CREAM, xf(0, 0.08, 0), 0);
        B.add(P, rbox(0.17, 0.038, 0.04, 0.015), CREAM, xf(0, -0.08, 0), 0);
        B.add(P, rbox(0.21, 0.038, 0.038, 0.015), CREAM, xf(0, 0, 0, 0, 0, 0.8), 0);
      });
      g.userData.k = i / 3;
      return g;
    });
  }

  const STATION = {
    // o que cada um usa para trabalhar, no próprio terreiro
    claude(g, m) {
      bone(g, m, 0, 0, 0.5, (B) => {
        B.add('wood', knead(rbox(0.86, 0.1, 0.38, 0.035), 0.02, 4, 2), '#a77a4d', xf(0, 0.34, 0));
        for (const x of [-0.33, 0.33])
          for (const z of [-0.11, 0.11])
            B.add('wood', rbox(0.075, 0.33, 0.075, 0.02), '#7a5236', xf(x, 0.16, z, 0, 0, x * 0.18));
        B.add('wood', rbox(0.36, 0.05, 0.18, 0.02), '#d9b27a', xf(0.02, 0.415, 0, 0, 0.14));
        B.add('clay', cyl(0.055, 0.045, 0.11, 10), '#5b8f86', xf(-0.33, 0.44, -0.05));
      });
      return {};
    },
    codex(g, m) {
      bone(g, m, 0, 0, 0.5, (B) => {
        for (const x of [-0.27, 0.27])
          for (const s of [-1, 1])
            B.add('wood', rbox(0.065, 0.58, 0.065, 0.02), '#7a5236', xf(x, 0.22, 0, s * 0.62));
        B.add(
          'wood',
          knead(cyl(0.105, 0.115, 0.98, 14), 0.02, 5, 2),
          '#8a6040',
          xf(0, 0.42, 0, 0, 0, Math.PI / 2),
        );
        for (const s of [-1, 1])
          B.add('wood', cyl(0.095, 0.095, 0.02, 14), '#e2bf8c', xf(s * 0.495, 0.42, 0, 0, 0, Math.PI / 2));
        for (let i = 0; i < 6; i++)
          B.add(
            'wood',
            cyl(0.07, 0.075, 0.42, 10),
            '#9a6d47',
            xf(
              0.88 + (i % 3) * 0.02,
              0.08 + Math.floor(i / 3) * 0.14,
              -0.2 + (i % 3) * 0.16,
              0,
              0,
              Math.PI / 2,
            ),
          );
      });
      return {};
    },
    hermes(g, m) {
      bone(g, m, 0.62, 0, -0.45, (B) => {
        [
          ['#c89a62', 0, 0.12, 0.3],
          ['#b98450', 0.06, 0.33, 0.2],
          ['#d9b27a', -0.29, 0.09, 0.2],
        ].forEach(([c, x, y, s], i) => {
          B.add('clay', knead(rbox(s, s * 0.78, s, 0.03), 0.015, 5, i), c, xf(x, y, 0, 0, i * 0.4));
          B.add('clay', rbox(s * 1.03, s * 0.8, 0.03, 0.01), '#b3503f', xf(x, y, 0, 0, i * 0.4));
        });
      });
      return {};
    },
    antigravity(g, m) {
      bone(g, m, 0.05, 0, 0.62, (B) => {
        for (let i = 0; i < 5; i++)
          B.add(
            'stone',
            knead(rbox(0.26, 0.17, 0.22, 0.06), 0.03, 5, i),
            '#b9ad98',
            xf(-0.44 + (i % 3) * 0.28 + (i > 2 ? 0.14 : 0), 0.08 + (i > 2 ? 0.17 : 0), 0, 0, i * 0.2),
          );
      });
      const rocks = [0, 1, 2].map((i) =>
        bone(g, m, 0, 0, 0, (B) =>
          B.add(
            'stone',
            knead(rbox(0.25, 0.17, 0.21, 0.06), 0.035, 5, i + 9),
            ['#cabda4', '#a39683', '#b9ad98'][i],
          ),
        ),
      );
      return { rocks };
    },
  };
  STATION.pi = (g, m) => {
    const n = 26,
      seeds = new THREE.InstancedMesh(paint(ball(0.036, 1), '#fff4d6'), m.clay, n);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      seeds.setMatrixAt(
        i,
        new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.6, 0.02, -Math.sin(a) * 0.6 + 0.25),
      );
    }
    seeds.castShadow = true;
    seeds.frustumCulled = false;
    g.add(seeds);
    return { seeds, n };
  };
  const TOOL = {
    claude: (arm, m) =>
      bone(arm, m, 0, -0.2, 0.03, (B) => {
        B.add('wood', cyl(0.022, 0.025, 0.34, 8), '#a77a4d', xf(0, 0, 0.13, Math.PI / 2));
        B.add('stone', rbox(0.2, 0.1, 0.1, 0.03), '#6f7672', xf(0, 0, 0.3, 0, Math.PI / 2));
      }),
    codex: (arm, m) =>
      bone(arm, m, 0, -0.22, 0.05, (B) => {
        B.add('stone', rbox(0.02, 0.12, 0.62, 0.008), '#c3c8c2', xf(0, -0.02, 0.32));
        B.add('wood', torus(0.07, 0.024), '#b3503f', xf(0, 0, -0.01, 0, Math.PI / 2));
      }),
    hermes: (arm, m) =>
      bone(arm, m, -0.18, -0.16, 0.24, (B) => {
        B.add('clay', knead(rbox(0.3, 0.22, 0.24, 0.035), 0.015, 5, 1), '#c89a62');
        B.add('clay', rbox(0.31, 0.225, 0.035, 0.01), '#b3503f');
      }),
  };

  class Mascot {
    constructor(id, mats, scene, i) {
      this.id = id;
      this.i = i;
      this.l = lot[id];
      this.info = HARNESSES[id];
      this.threads = 1;
      this.left = 0.62;
      this.state = 'work';
      this.prev = null;
      this.t0 = -99;
      this.seed = i * 1.7;
      this.root = new THREE.Group();
      this.rig = BUILD[id](this.root, mats);
      this.root.scale.setScalar(1.12);
      scene.add(this.root);
      const l = this.l,
        w = at(l, -0.05 * l.s + (id === 'claude' ? 0.75 : id === 'codex' ? 0.7 : 0.62), 1.12 * l.s);
      this.station = new THREE.Group();
      this.station.position.set(w.x, l.y + 0.02, w.z);
      this.station.rotation.y = l.a;
      this.stuff = STATION[id](this.station, mats);
      scene.add(this.station);
      this.tool = TOOL[id]?.(this.rig.armR, mats);
      const p = (x, z, ry = 0) => {
        const q = at(l, x, z);
        return { x: q.x, y: height(q.x, q.z), z: q.z, ry: l.a + ry };
      };
      this.spots = {
        work: { x: w.x, y: l.y, z: w.z, ry: l.a },
        rest: p(-1.0 * l.s, 0.62 * l.s, 0.3),
        limit: p(-0.8 * l.s, 0.95 * l.s, 0.2),
      };
      const a = [0.55, 2.35, -0.75, 3.7, 1.45][i],
        pr = pad.praca,
        ix = pr.x + Math.cos(a) * 1.35,
        iz = pr.z + Math.sin(a) * 1.35;
      this.spots.idle = { x: ix, y: height(ix, iz) + 0.09, z: iz, ry: [0.5, -0.5, 0.35, -0.2, 0.1][i] };
      bone(scene, mats, ix, height(ix, iz) + 0.03, iz, (B) => {
        B.add('moss', knead(cyl(0.52, 0.58, 0.11, 26), 0.09, 6, i), '#d1a95c');
        B.add(P, knead(rbox(0.42, 0.13, 0.24, 0.06), 0.03, 5, i), this.info.color, xf(0, 0.1, -0.36));
      });
      bone(scene, mats, this.spots.rest.x, this.spots.rest.y, this.spots.rest.z, (B) =>
        B.at(xf(0, 0, 0, 0, this.spots.rest.ry), () => {
          B.add('wood', knead(cyl(0.27, 0.3, 0.24, 18), 0.03, 4, i), '#8a6040', xf(0, 0.12, 0));
          B.add('wood', cyl(0.25, 0.25, 0.02, 18), '#d9b27a', xf(0, 0.245, 0));
        }),
      );
      this.mug = bone(this.rig.armL, mats, 0.02, -0.22, 0.09, (B) => {
        B.add(P, cyl(0.062, 0.05, 0.11, 12), CREAM);
        B.add(P, torus(0.036, 0.012), CREAM, xf(-0.07, 0, 0));
        B.add(P, cyl(0.052, 0.052, 0.01, 12), '#7a4a2c', xf(0, 0.055, 0));
      });
      this.glass = hourglass(mats);
      const hg = p(-0.8 * l.s + 0.72, 1.0 * l.s);
      this.glass.g.position.set(hg.x, hg.y, hg.z);
      this.glass.g.rotation.y = l.a;
      scene.add(this.glass.g);
      this.z = zeds(mats);
      this.z.forEach((q) => scene.add(q));
      this.track = TRACK;
      this.pos = new THREE.Vector3();
      this.tint = 0;
    }
    set(state, now) {
      if (state === this.state) return;
      this.prev = { ...this.here, ry: this.root.rotation.y };
      this.state = state;
      this.t0 = now;
    }
    get here() {
      return { x: this.root.position.x, y: this.root.position.y, z: this.root.position.z };
    }
    update(t, cam) {
      const { rig: r, state: s, root } = this,
        u = t + this.seed,
        sp = this.spots[s],
        S = Math.sin;
      r.body.rotation.set(0, 0, 0);
      r.body.scale.set(1, 1, 1);
      r.body.position.y = r.y0 ??= r.body.position.y;
      r.hat.rotation.set(0, 0, 0);
      r.armL.rotation.set(0, 0, -0.35);
      r.armR.rotation.set(0, 0, 0.35);
      r.legs.forEach((g) => g.rotation.set(0, 0, 0));
      root.rotation.set(0, sp.ry, 0);
      const walkT = 1.8,
        k = (t - this.t0) / walkT,
        walking = this.prev && k < 1;
      this.tool && (this.tool.visible = s === 'work' && !walking);
      this.mug.visible = s === 'rest' && !walking;
      this.glass.g.visible = s === 'limit' && !walking;
      this.station.visible = s !== 'limit' || walking;
      this.z.forEach((q) => (q.visible = s === 'idle' && !walking));
      this.stuff.rocks?.forEach((q) => (q.visible = s === 'work' && !walking));
      let look = 'open';
      if ((u * 0.9) % 3.4 < 0.17) look = 'shut';
      let px = sp.x,
        py = sp.y,
        pz = sp.z;
      const breathe = S(u * 1.9);
      if (walking) {
        const e = smooth(0, 1, k);
        px = lerp(this.prev.x, sp.x, e);
        pz = lerp(this.prev.z, sp.z, e);
        py = height(px, pz) + Math.abs(S(t * 11)) * 0.13;
        root.rotation.y = Math.atan2(sp.x - this.prev.x, sp.z - this.prev.z);
        r.legs.forEach((g, i) => (g.rotation.x = S(t * 13 + (i % 2) * Math.PI) * 0.8));
        r.armL.rotation.x = S(t * 13) * 0.8;
        r.armR.rotation.x = -S(t * 13) * 0.8;
      } else if (s === 'work') {
        if (this.id === 'claude') {
          const c = (u * 1.55) % 1,
            up = c < 0.55 ? smooth(0, 0.55, c) : 1 - smooth(0.55, 0.7, c);
          r.armR.rotation.set(-0.75 - up * 1.75, 0, 0.1);
          r.armL.rotation.set(-1.15, 0, -0.1);
          r.body.rotation.x = 0.16 - up * 0.2;
          r.body.scale.y = 1 + up * 0.06 - (c > 0.66 && c < 0.8 ? 0.08 : 0);
          r.hat.rotation.z = up * 0.25;
        } else if (this.id === 'codex') {
          const q = S(u * 6.5);
          r.armR.rotation.set(-1.2 + q * 0.28, 0, 0.05);
          r.armL.rotation.set(-1.0, 0, -0.1);
          r.body.rotation.x = 0.16 + q * 0.09;
          r.body.position.y += Math.abs(q) * 0.015;
          r.legs[0].rotation.x = -0.25;
          r.legs[1].rotation.x = 0.3;
        } else if (this.id === 'hermes') {
          const T = this.track,
            c = (u * 0.085) % 1,
            go = c < 0.5,
            e = (go ? c * 2 : 2 - c * 2) * (T.length - 1.01),
            n = Math.floor(e),
            a = T[n],
            b = T[n + 1],
            f = e - n;
          px = lerp(a.x, b.x, f);
          pz = lerp(a.z, b.z, f);
          py = height(px, pz) + Math.abs(S(u * 10)) * 0.1;
          const d = go ? 1 : -1;
          root.rotation.y = Math.atan2((b.x - a.x) * d, (b.z - a.z) * d);
          r.legs.forEach((g, i) => (g.rotation.x = S(u * 10 + i * Math.PI) * 0.95));
          r.body.rotation.x = 0.2;
          r.cloak.rotation.x = 0.5 + S(u * 10) * 0.16;
          this.tool.visible = go;
          r.armR.rotation.set(go ? -1.25 : S(u * 10) * 0.9, 0, go ? 0 : 0.3);
          r.armL.rotation.set(go ? -1.25 : -S(u * 10) * 0.9, 0, go ? 0 : -0.3);
        } else if (this.id === 'pi') {
          // compasso: um pé fincado, o outro risca o círculo
          const c = (u * 0.2) % 1,
            a = c * Math.PI * 2,
            l = this.l,
            q = at(l, -0.05 * l.s + 0.62, 1.12 * l.s + 0.25),
            g = a + l.a;
          root.rotation.y = g;
          px = q.x + Math.cos(g) * 0.3;
          pz = q.z - S(g) * 0.3;
          py = l.y - 0.02;
          r.legs[0].rotation.z = -0.36;
          r.legs[1].rotation.z = 0.36;
          r.body.rotation.z = S(a * 4) * 0.05;
          r.hat.rotation.z = -S(a * 4) * 0.25;
          r.armL.rotation.z = -1.25 + S(a * 4) * 0.2;
          r.armR.rotation.z = 1.25 + S(a * 4) * 0.2;
          this.stuff.seeds.count = Math.max(1, Math.ceil(c * this.stuff.n));
        } else {
          r.body.position.y += 0.18 + S(u * 2.2) * 0.05;
          r.armL.rotation.set(-2.0 + S(u * 2.2) * 0.2, 0, -0.5);
          r.armR.rotation.set(-2.0 - S(u * 2.2) * 0.2, 0, 0.5);
          this.stuff.rocks.forEach((q, i) => {
            const c = (u * 0.16 + i / 3) % 1,
              e = smooth(0.05, 0.42, c) - smooth(0.7, 0.95, c),
              a = c * 6.283 + i;
            q.position.set(
              0.05 + Math.cos(a) * 0.5 * e,
              0.42 + e * (1.05 + i * 0.08),
              0.62 + S(a) * 0.32 * e,
            );
            q.rotation.set(a * e, a, a * 0.6 * e);
          });
        }
      } else if (s === 'rest') {
        // sentado no toco, com chá
        if (!r.floats) py += 0.1;
        else py -= 0.02;
        r.legs.forEach((g, i) => (g.rotation.x = -1.15 + S(u * 2.4 + i * 1.6) * 0.3));
        r.body.scale.set(1 - breathe * 0.02, 1 + breathe * 0.045, 1 - breathe * 0.02);
        const sip = smooth(0.7, 0.8, (u * 0.12) % 1) - smooth(0.9, 0.98, (u * 0.12) % 1);
        r.armL.rotation.set(-1.0 - sip * 1.0, 0, -0.1 + sip * 0.5);
        r.armR.rotation.set(-0.35, 0, 0.2);
        r.body.rotation.z = S(u * 0.8) * 0.09;
        if (sip > 0.4) look = 'shut';
      } else if (s === 'idle') {
        // dormindo na praça
        look = 'shut';
        root.rotation.z = 0;
        r.body.position.y -= r.floats ? 0.12 : 0.14;
        const b2 = S(u * 1.25);
        r.body.scale.set(1.05 + b2 * 0.035, 0.88 + b2 * 0.085, 1.05);
        r.body.rotation.x = -0.12;
        r.body.rotation.z = 0.2 + b2 * 0.02;
        r.hat.rotation.z = -0.25;
        r.legs.forEach((g, i) => {
          g.rotation.x = -1.4;
          g.rotation.z = (i % 2 ? 1 : -1) * 0.25;
        });
        r.armL.rotation.set(-0.5, 0, 0.2);
        r.armR.rotation.set(-0.5, 0, -0.2);
        this.z.forEach((q) => {
          const c = (u * 0.22 + q.userData.k) % 1;
          q.position.set(px + 0.25 + S(c * 7) * 0.09 + c * 0.25, py + 0.8 + c * 0.95, pz);
          q.scale.setScalar((0.55 + c * 0.75) * smooth(0, 0.12, c) * (1 - smooth(0.8, 1, c)) + 0.001);
          q.quaternion.copy(cam.quaternion);
        });
      } else {
        // sem cota: caído ao lado da ampulheta
        look = 'dizzy';
        const b2 = S(u * 2.6);
        if (r.floats) r.body.position.y -= 0.17;
        else r.body.position.y -= 0.12;
        r.body.scale.set(1.12, 0.76 + b2 * 0.035, 1.08);
        r.body.rotation.x = 0.28;
        r.body.rotation.z = -0.1;
        r.hat.rotation.z = 0.7;
        r.hat.rotation.x = 0.4;
        r.legs.forEach((g, i) => {
          g.rotation.x = -1.45;
          g.rotation.z = (i % 2 ? 1 : -1) * 0.4;
        });
        r.armL.rotation.set(-0.25, 0, -0.95);
        r.armR.rotation.set(-0.25, 0, 0.95);
        this.glass.set(this.left, t);
      }
      if (r.ring) {
        r.ring.rotation.y = u * (s === 'work' ? 1.7 : s === 'rest' ? 0.35 : 0.06);
        r.ring.rotation.x = s === 'limit' ? 0.5 : 0.16;
        r.ring.position.y = s === 'limit' ? -0.04 : 0.07;
      }
      for (const e of ['open', 'shut', 'dizzy']) r.eyes[e].visible = e === look;
      if (this.id === 'pi' && !walking) py -= { work: 0, rest: 0.22, idle: 0.24, limit: 0.2 }[s]; // pernas longas: assenta no toco e na esteira
      root.position.set(px, py, pz);
      this.pos.set(px, py + (this.id === 'hermes' ? 1.42 : this.id === 'antigravity' ? 1.5 : 1.28), pz);
    }
  }

  return { HARNESSES, STATES, BUILD, Mascot };
}
