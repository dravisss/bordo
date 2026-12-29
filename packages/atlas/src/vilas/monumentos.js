// O marco de cada vila grande. O tipo sai do nome e das etiquetas do projeto; sem pista, sai de um sorteio fixo pelo nome.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paint, knead, xf } from './kit.js';
const plano = (s) =>
  (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const PISTAS = [
  [/^pi\b/, 'pi'],
  [/ovo|ovi(?!d)/, 'ovo'],
  [/2ndbrain|obsidian|wiki|bibliotec/, 'torre'],
  [/bordo.*next/, 'navio'],
  [/^bordo|caderno|livro/, 'livro'],
  [/bandolim|violao|kalimba|guitarra/, 'alaude'],
  [/sonor|music|audio|harmon/, 'lira'],
  [/astrolab|cartografia/, 'armilar'],
  [/cartor|mapeament|mapa/, 'rosa'],
  [/orgmap|governan/, 'circulo'],
  [/loop|trama|causa/, 'lacos'],
  [/vsm|sistem/, 'totem'],
  [/cardus|cardo/, 'cardo'],
  [/pesquis|research|observat/, 'observatorio'],
  [/jogo|game|cubo/, 'dado'],
  [/design|prototip|atelie/, 'lapis'],
  [/agent|autonom|codex/, 'engrenagem'],
  [/clube|comunidade/, 'sino'],
];
const SORTE = ['farol', 'obelisco', 'ampulheta', 'sino', 'observatorio', 'rosa', 'totem'];
export const semente = (s) => {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967296;
};
export function tipoDe({ slug, name, tags = [] }) {
  for (const t of [name, ...tags].map(plano)) for (const [r, k] of PISTAS) if (r.test(t)) return k;
  return SORTE[Math.floor(semente(slug) * SORTE.length)];
}
const PEDRA = '#cfc4ae',
  PEDRA2 = '#a99c86',
  MAD = '#7a5236',
  OURO = '#d8a63e',
  TINTAS = ['#c4553a', '#3f7f9b', '#7d6aa8', '#c98d2b', '#3f8069', '#b0506e'];
/** Geometria com a base em y = 0 e uns 5 de altura. */
export function monumento(tipo, slug) {
  const L = [],
    cor = TINTAS[Math.floor(semente(slug + 'cor') * TINTAS.length)],
    add = (g, c, m, jit = 0.08) => {
      const h = g.index ? g.toNonIndexed() : g;
      for (const k of Object.keys(h.attributes)) if (k !== 'position' && k !== 'normal') h.deleteAttribute(k);
      paint(h, c, jit, L.length + 1);
      if (m) h.applyMatrix4(m);
      L.push(h);
    };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d),
    cil = (a, b, h, s = 10) => new THREE.CylinderGeometry(a, b, h, s),
    vela = (w, h) => {
      const g = new THREE.BoxGeometry(w, h, 0.07, 6, 3, 1),
        p = g.attributes.position;
      for (let i = 0; i < p.count; i++)
        p.setZ(i, p.getZ(i) + 0.42 * (1 - ((2 * p.getX(i)) / w) ** 2) * (1 - (p.getY(i) / h) ** 2));
      g.computeVertexNormals();
      return g;
    },
    bola = (r, d = 1) => new THREE.IcosahedronGeometry(r, d),
    anel = (r, t, a = Math.PI * 2, s = 22) => new THREE.TorusGeometry(r, t, 6, s, a),
    M = Math,
    P = M.PI;
  // penhasco de pedra que segura o marco
  add(knead(cil(1.35, 2.1, 6, 9).toNonIndexed(), 0.22, 0.7, 5), PEDRA2, xf(0, -2.95, 0));
  add(cil(1.55, 1.45, 0.24, 14), PEDRA, xf(0, 0.1, 0));
  ({
    lira() {
      for (const s of [-1, 1])
        add(
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3(
              [
                [0, 0.3],
                [1.15, 0.9],
                [1.25, 2.3],
                [0.75, 3.6],
                [1.25, 4.6],
              ].map(([x, y]) => new THREE.Vector3(x * s, y, 0)),
            ),
            18,
            0.17,
            7,
          ),
          OURO,
        );
      add(cil(0.1, 0.1, 2.2, 8), OURO, xf(0, 3.9, 0, 0, 0, P / 2));
      add(bola(0.62, 1), cor, xf(0, 0.6, 0, 0, 0, 0, [1.3, 0.7, 0.7]));
      for (let i = -2; i < 3; i++) add(cil(0.025, 0.025, 3.1, 4), '#f6ecd0', xf(i * 0.2, 2.35, 0));
    },
    alaude() {
      add(bola(1.25, 2), cor, xf(0, 1.55, 0, 0, 0, 0, [1, 1.25, 0.55]));
      add(cil(0.98, 0.98, 0.1, 18), '#e2bd83', xf(0, 1.55, 0.62, P / 2, 0, 0, [1, 1, 1.18]));
      add(cil(0.3, 0.3, 0.12, 12), '#3d2a1c', xf(0, 1.8, 0.65, P / 2));
      add(box(0.36, 2.5, 0.22), MAD, xf(0, 3.8, 0.42));
      add(box(0.62, 0.8, 0.18), '#5a3b26', xf(0, 5.2, 0.28, -0.35));
      for (const s of [-1, 1])
        for (const y of [5, 5.35]) add(cil(0.05, 0.05, 0.34, 5), '#f2e6c9', xf(s * 0.42, y, 0.25, 0, 0, P / 2));
    },
    livro() {
      for (const s of [-1, 1]) {
        add(box(1.9, 2.7, 0.16), cor, xf(s * 0.86, 1.85, -0.12, -0.22, -s * 0.42));
        add(box(1.72, 2.45, 0.26), '#f7edd2', xf(s * 0.82, 1.9, 0.08, -0.22, -s * 0.42));
        for (let i = 0; i < 4; i++)
          add(box(1.15, 0.07, 0.03), '#8d7c62', xf(s * 0.82, 2.6 - i * 0.42, 0.06 + i * 0.09, -0.22, -s * 0.42));
      }
      add(box(0.3, 3.1, 0.05), '#e8b83e', xf(0, 1.8, 0.32, -0.22));
    },
    torre() {
      let y = 0.22;
      for (let i = 0; i < 9; i++) {
        const h = 0.46 + ((i * 7) % 3) * 0.08,
          w = 2 - i * 0.1,
          a = (((i * 37) % 11) - 5) * 0.09;
        add(box(w, h, 1.4), TINTAS[i % 6], xf(0, y + h / 2, 0, 0, a, 0));
        add(box(w * 0.94, h * 0.7, 1.36), '#f3e7c8', xf(M.sin(a) * 0.05, y + h / 2, 0.05, 0, a, 0));
        y += h;
      }
      add(bola(0.42, 1), '#f3c552', xf(0, y + 0.4, 0));
    },
    navio() {
      add(knead(new THREE.CylinderGeometry(1.7, 0.85, 1.2, 12), 0.04, 2, 3), MAD, xf(0, 1.0, 0, 0, 0, 0, [1.35, 1, 0.55]));
      add(cil(1.78, 1.78, 0.14, 12), '#c99a5a', xf(0, 1.62, 0, 0, 0, 0, [1.35, 1, 0.55]));
      for (const [x, h, w] of [
        [-1.05, 2.8, 1.25],
        [0.55, 3.7, 1.7],
      ]) {
        add(cil(0.08, 0.1, h + 0.5, 6), '#5a3b26', xf(x, 1.6 + h / 2, 0));
        for (let i = 0; i < 2; i++)
          add(vela(w * (1.25 - i * 0.3), h * (0.42 - i * 0.08)), i ? '#f7eed8' : '#efe0bd', xf(x, 2.75 + i * h * 0.44, 0.12));
        add(box(0.6, 0.28, 0.03), cor, xf(x + 0.32, 2 + h, 0));
      }
      add(cil(0.05, 0.09, 1.4, 5), '#5a3b26', xf(2.5, 2.05, 0, 0, 0, -1.1));
    },
    armilar() {
      add(cil(0.18, 0.5, 1.2, 8), OURO, xf(0, 0.8, 0));
      for (const [rx, ry, t] of [
        [0, 0, 0.11],
        [P / 2, 0, 0.09],
        [0.9, 0.5, 0.09],
        [0.4, 1.4, 0.07],
      ])
        add(anel(1.65, t), OURO, xf(0, 3.1, 0, rx, ry));
      add(bola(0.62, 2), cor, xf(0, 3.1, 0));
      add(cil(0.05, 0.05, 4.1, 5), '#8a6a2a', xf(0, 3.1, 0, 0, 0, 0.41));
    },
    rosa() {
      add(anel(1.75, 0.16, P * 2, 28), PEDRA, xf(0, 2.35, 0));
      for (let i = 0; i < 8; i++) {
        const a = (i * P) / 4,
          l = i % 2 ? 1.1 : 2.15;
        add(
          new THREE.ConeGeometry(0.3, l, 4),
          i % 2 ? '#efe0bb' : i ? OURO : cor,
          xf((M.sin(a) * l) / 2, 2.35 + (M.cos(a) * l) / 2, 0, 0, 0, -a, [1, 1, 0.45]),
        );
      }
      add(bola(0.3, 1), '#3d2a1c', xf(0, 2.35, 0.1));
    },
    circulo() {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * P * 2;
        add(knead(box(0.55, 3 + (i % 3) * 0.25, 0.42), 0.06, 1.5, i), PEDRA, xf(M.sin(a) * 1.5, 1.6, M.cos(a) * 1.5, 0, a));
        add(
          knead(box(1.35, 0.36, 0.5), 0.04, 1.5, i + 9),
          PEDRA2,
          xf(M.sin(a + 0.45) * 1.42, 3.35, M.cos(a + 0.45) * 1.42, 0, a + 0.45),
        );
      }
      add(bola(0.66, 1), cor, xf(0, 4.4, 0));
      add(cil(0.1, 0.16, 3.8, 6), MAD, xf(0, 2, 0));
    },
    lacos() {
      [
        [-0.85, 1.75, 0.3],
        [0.85, 1.75, 1.2],
        [0, 3.35, -0.5],
      ].forEach(([x, y, r], i) => {
        add(anel(1.15, 0.19, P * 1.82), [cor, OURO, '#3f8069'][i], xf(x, y, 0, 0, r * 0.8, r));
        add(
          new THREE.ConeGeometry(0.42, 0.75, 7),
          [cor, OURO, '#3f8069'][i],
          xf(x + M.cos(r) * 1.15 * M.cos(r * 0.8), y + M.sin(r) * 1.15, -M.sin(r * 0.8) * 1.1, 0, 0, r + P),
        );
      });
    },
    totem() {
      [
        [1.15, 0.8, cor],
        [1.0, 0.72, '#f0e2bd'],
        [0.86, 0.66, OURO],
        [0.7, 0.6, '#3f8069'],
        [0.52, 0.54, '#c4553a'],
      ].reduce((y, [r, h, c]) => {
        add(cil(r, r * 0.92, h, 12), c, xf(0, y + h / 2, 0));
        add(cil(r * 0.6, r * 0.6, 0.22, 10), MAD, xf(0, y + h + 0.1, 0));
        return y + h + 0.2;
      }, 0.22);
      add(new THREE.ConeGeometry(0.4, 0.8, 8), OURO, xf(0, 5, 0));
    },
    cardo() {
      add(cil(0.13, 0.2, 3, 7), '#5f8448', xf(0, 1.6, 0));
      for (let i = 0; i < 5; i++)
        add(
          new THREE.ConeGeometry(0.3, 1.7, 4),
          '#6f9550',
          xf(
            M.sin(i * 2.4) * 0.65,
            0.8 + i * 0.4,
            M.cos(i * 2.4) * 0.65,
            M.cos(i * 2.4) * 1.05,
            0,
            -M.sin(i * 2.4) * 1.05,
            [1, 1, 0.4],
          ),
        );
      add(bola(0.92, 1), '#6f9550', xf(0, 3.5, 0, 0, 0, 0, [1, 0.95, 1]));
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4,
          r = M.sqrt(i / 26) * 0.95;
        add(
          new THREE.ConeGeometry(0.11, 1.55, 4),
          i % 3 ? '#9a5cb4' : '#c78ad8',
          xf(M.sin(a) * r * 0.95, 4.55 - r * 0.25, M.cos(a) * r * 0.95, M.cos(a) * r * 0.65, 0, -M.sin(a) * r * 0.65),
        );
      }
    },
    observatorio() {
      add(cil(1.3, 1.4, 1.9, 14), '#f0e6cd', xf(0, 1.15, 0));
      add(cil(1.48, 1.48, 0.18, 14), MAD, xf(0, 2.15, 0));
      add(new THREE.SphereGeometry(1.36, 14, 7, 0, P * 2, 0, P / 2), cor, xf(0, 2.2, 0));
      add(cil(0.3, 0.38, 2.6, 10), OURO, xf(0.75, 3.6, 0.45, 0.45, 0, -0.75));
      add(cil(0.42, 0.42, 0.2, 10), '#3d2a1c', xf(1.55, 4.45, 0.92, 0.45, 0, -0.75));
      add(box(0.6, 1.1, 0.1), MAD, xf(0, 0.8, 1.36));
    },
    dado() {
      add(box(1.9, 1.9, 1.9), cor, xf(0, 1.25, 0, 0, 0.45));
      add(box(1.35, 1.35, 1.35), '#f5ead0', xf(0.1, 3.0, 0, 0.62, 0.9, 0.62));
      for (const [x, y] of [
        [-0.5, 0.5],
        [0.5, -0.5],
        [0, 0],
        [-0.5, -0.5],
        [0.5, 0.5],
      ])
        add(cil(0.19, 0.19, 0.05, 9), '#f5ead0', xf(0, 1.25, 0, 0, 0.45).multiply(xf(x, y, 0.96, P / 2)));
    },
    lapis() {
      for (const [s, c] of [
        [-1, cor],
        [1, '#3f8069'],
      ]) {
        const m = xf(s * 0.15, 2.7, s * 0.16, 0, 0, s * 0.42);
        add(cil(0.34, 0.34, 3.5, 6), c, m.clone());
        add(new THREE.ConeGeometry(0.34, 0.8, 6), '#ecd2a0', m.clone().multiply(xf(0, 2.15, 0)));
        add(new THREE.ConeGeometry(0.13, 0.3, 6), '#332820', m.clone().multiply(xf(0, 2.42, 0.0)));
        add(cil(0.36, 0.36, 0.4, 6), '#d9857c', m.clone().multiply(xf(0, -1.95, 0)));
      }
      add(box(2.6, 0.5, 0.1), '#e2bd62', xf(0, 1.1, 0.5));
    },
    engrenagem() {
      for (const [x, y, r, c, n] of [
        [-0.35, 2.05, 1.5, OURO, 10],
        [1.25, 4.0, 0.85, cor, 8],
      ]) {
        add(anel(r * 0.78, r * 0.17), c, xf(x, y, 0));
        add(cil(r * 0.26, r * 0.26, 0.5, 10), c, xf(x, y, 0, P / 2));
        for (let i = 0; i < n; i++) {
          const a = (i / n) * P * 2 + (r < 1 ? 0.2 : 0);
          add(box(r * 0.26, r * 0.28, 0.4), c, xf(x + M.sin(a) * r, y + M.cos(a) * r, 0, 0, 0, -a));
        }
        for (let i = 0; i < 3; i++) add(box(r * 1.5, r * 0.13, 0.22), c, xf(x, y, 0, 0, 0, (i * P) / 3));
      }
    },
    pi() {
      for (const [x, z] of [
        [-0.72, 0.1],
        [0.72, -0.12],
      ])
        add(knead(box(0.62, 3.6, 0.7), 0.05, 1.2, 3), PEDRA, xf(x, 1.95, 0, 0, 0, z));
      add(knead(box(3.5, 0.66, 0.82), 0.06, 1.2, 8), cor, xf(0, 4.0, 0, 0, 0, 0.04));
      add(knead(box(0.6, 0.6, 0.78), 0.05, 1.2, 4), cor, xf(-1.62, 3.55, 0, 0, 0, 0.5));
    },
    ovo() {
      for (let i = 0; i < 3; i++)
        add(anel(1.45 - i * 0.08, 0.3, P * 2, 14), ['#9a6f42', '#b58a55', '#7d5733'][i], xf(0, 0.4 + i * 0.32, 0, P / 2, 0, i));
      add(new THREE.SphereGeometry(1.32, 16, 12), '#f6ecd6', xf(0, 2.55, 0, 0, 0, 0.1, [1, 1.36, 1]));
      for (let i = 0; i < 9; i++) {
        const y = M.sin(i * 1.7) * 0.7,
          a = i * 2.4,
          r = M.sqrt(1 - y * y);
        add(
          cil(0.2, 0.2, 0.06, 7),
          cor,
          xf(M.sin(a) * r * 1.3, 2.55 + y * 1.78, M.cos(a) * r * 1.3, P / 2, 0, -a).multiply(xf(0, 0, 0)),
        );
      }
    },
    farol() {
      [0, 1, 2, 3].forEach((i) =>
        add(cil(0.98 - (i + 1) * 0.1, 0.98 - i * 0.1, 0.88, 12), i % 2 ? cor : '#f5ead0', xf(0, 0.66 + i * 0.88, 0)),
      );
      add(cil(0.85, 0.85, 0.12, 12), MAD, xf(0, 3.8, 0));
      add(cil(0.45, 0.45, 0.6, 10), '#ffd873', xf(0, 4.15, 0));
      add(new THREE.ConeGeometry(0.72, 0.7, 10), cor, xf(0, 4.8, 0));
    },
    obelisco() {
      add(cil(0.42, 0.8, 3.9, 4), PEDRA, xf(0, 2.15, 0, 0, P / 4));
      add(new THREE.ConeGeometry(0.42, 0.75, 4), OURO, xf(0, 4.45, 0, 0, P / 4));
      for (let i = 0; i < 3; i++) add(box(1.08 - i * 0.14, 0.14, 1.08 - i * 0.14), cor, xf(0, 0.9 + i * 1.05, 0));
    },
    ampulheta() {
      for (const y of [0.4, 4.5]) add(cil(1.2, 1.2, 0.28, 12), MAD, xf(0, y, 0));
      add(new THREE.ConeGeometry(1, 2, 12), '#f0dfae', xf(0, 1.5, 0));
      add(new THREE.ConeGeometry(1, 2, 12), '#cfe3e0', xf(0, 3.4, 0, P));
      for (let i = 0; i < 3; i++) add(cil(0.1, 0.1, 4, 6), OURO, xf(M.sin(i * 2.1) * 1.05, 2.45, M.cos(i * 2.1) * 1.05));
    },
    sino() {
      for (const s of [-1, 1]) add(box(0.3, 4.2, 0.36), MAD, xf(s * 1.3, 2.3, 0, 0, 0, s * 0.06));
      add(box(3.3, 0.34, 0.44), MAD, xf(0, 4.4, 0));
      add(
        new THREE.LatheGeometry(
          [
            [0.05, 1.7],
            [0.5, 1.6],
            [0.66, 1],
            [0.76, 0.5],
            [1.1, 0],
          ].map(([x, y]) => new THREE.Vector2(x, y)),
          14,
        ),
        OURO,
        xf(0, 2.4, 0),
      );
      add(bola(0.24, 1), '#5a3b26', xf(0, 2.3, 0));
    },
  })[tipo]();
  return mergeGeometries(L);
}
