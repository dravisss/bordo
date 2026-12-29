// As cinco áreas do projeto moram em construções que a vila já tinha.
import * as THREE from 'three';
import { Builder, knead, rbox, ball, cyl, tube, torus, xf, paint, lerp } from '../kit.js';

export function fazLugares({ porte, terreno }) {
  const { P, K } = porte;
  const { pad, lot, at, height, HILL, outline, FLOOR } = terreno;

  const loc = (p, x, z) => ({
    x: p.x + Math.cos(p.rot) * x + Math.sin(p.rot) * z,
    z: p.z - Math.sin(p.rot) * x + Math.cos(p.rot) * z,
  });
  const spot = (o) => ({ ...o, y: height(o.x, o.z) }),
    A = lot.l3a,
    oak = { x: HILL.x + 0.2, z: HILL.z - 0.9 };
  /** x,z = quadro; b = construção; side = de que lado do quadro a construção está. */
  const N = {
    projeto: ['Visão geral', 'Praça'],
    sessoes: ['Sessões', 'Correio'],
    entregas: ['Entregas', 'Galeria'],
    arquivos: ['Arquivos', 'Arquivo'],
    ambiente: ['Ambiente', 'Moinho'],
    memoria: ['Memória', 'Carvalho'],
  };
  // vila pequena tem um quadro só, que troca de painel
  const um = () => {
    const [x, z, side] = [
      [1.45, 0.35, -1],
      [2.85, 2.5, -1],
      [5.75, 3.7, -1],
    ][P];
    return Object.fromEntries(
      Object.entries(N).map(([k, [n, b]]) => [
        k,
        spot({ n, b: P ? 'Quadro da praça' : 'Quadro', x, z, rot: 0.05, side, um: true }),
      ]),
    );
  };
  const PLACES =
    P < 3
      ? um()
      : {
          projeto: spot({
            n: 'Visão geral',
            b: 'Praça',
            x: -6.5 * K,
            z: 8.5 * K,
            rot: -0.04,
            side: 1,
            hit: [-3.7 * K, 1, 9 * K, 0.7],
          }),
          sessoes: spot({
            n: 'Sessões',
            b: 'Correio',
            x: pad.chale1.x + 2.2,
            z: pad.chale1.z + 0.6,
            rot: -0.12,
            // na vila média o arco da toca ao lado encosta no quadro: aberto, ele passa à frente
            frente: P === 3 ? 1.35 : 0.5,
            side: -1,
            hit: [pad.chale1.x, 2.2, pad.chale1.z, 1.7],
          }),
          entregas: spot({
            n: 'Entregas',
            b: 'Galeria',
            x: pad.torre.x - 2.2,
            z: pad.torre.z + 2.1,
            rot: 0.08,
            side: 1,
            hit: [pad.torre.x, 2.6, pad.torre.z, 1.9],
          }),
          arquivos: spot({
            n: 'Arquivos',
            b: 'Arquivo',
            ...(({ x, z }) => ({ x, z }))(at(A, 1.25, 0.75)),
            rot: -0.12,
            side: -1,
            hit: [A.x, A.y + 0.8, A.z, 1.1],
          }),
          ambiente: spot({
            n: 'Ambiente',
            b: 'Moinho',
            ...loc(pad.moinho, -1.7, 1.5),
            rot: 0.02,
            side: 1,
            hit: [pad.moinho.x, pad.moinho.y + 1.8, pad.moinho.z, 1.9],
          }),
          memoria: spot({
            n: 'Memória',
            b: 'Carvalho',
            x: oak.x - 1.75,
            z: oak.z + 1.5,
            rot: -0.05,
            side: 1,
            hit: [oak.x, height(oak.x, oak.z) + 3, oak.z, 2.1],
          }),
        };
  /** Vista livre à frente de cada quadro. */
  const inView = (x, z) =>
    Object.values(PLACES).some((p) => {
      const dx = x - p.x,
        dz = z - p.z,
        f = dx * Math.sin(p.rot) + dz * Math.cos(p.rot),
        s = dx * Math.cos(p.rot) - dz * Math.sin(p.rot);
      return f > -0.9 && f < 5.5 && Math.abs(s) < 1.7;
    });

  const WOOD = '#7a5236',
    WOOD_L = '#a77a4d',
    WOOD_D = '#4c3324',
    C = (h) => new THREE.Color(h);
  const TOOL = {
    Claude: '#cf6a45',
    Codex: '#4b86a8',
    Hermes: '#d8a02f',
    Antigravity: '#8a75b8',
    Pi: '#4f9c84',
  };
  function inst(g, geo, mat, ms, color) {
    if (!ms.length) return null;
    const m = new THREE.InstancedMesh(geo, mat, ms.length);
    ms.forEach((x, i) => {
      m.setMatrixAt(i, x);
      if (color) m.setColorAt(i, C(color(i)));
    });
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  }

  function buildPlaces(M, data) {
    const B = new Builder(),
      g = new THREE.Group(),
      out = { group: g, pics: [], lamps: [] },
      white = '#ffffff';
    if (P >= 3) {
      // Correio: estante de cartas, uma por sessão; cor do harness, mais viva quanto mais recente
      {
        const q = loc(pad.chale1, -1.2, 1.6),
          y = height(q.x, q.z),
          base = xf(q.x, y, q.z, 0, 0.12),
          cols = 12,
          n = Math.min(data.total.sessions, 120),
          rows = Math.ceil(n / cols),
          s = 0.128,
          W = cols * s,
          H = rows * s,
          ms = [];
        B.at(base, () => {
          B.add(
            'wood',
            knead(rbox(W + 0.16, H + 0.14, 0.2, 0.04), 0.02, 3, 4),
            WOOD_D,
            xf(0, 0.42 + H / 2, -0.06),
          );
          for (let r = 0; r <= rows; r++)
            B.add('wood', knead(rbox(W + 0.1, 0.03, 0.22, 0.01), 0.01, 5, r), WOOD_L, xf(0, 0.42 + r * s, 0));
          for (const x of [-1, 1])
            B.add(
              'wood',
              knead(rbox(0.1, H + 0.72, 0.12, 0.03), 0.02, 4, x),
              WOOD,
              xf(x * (W / 2 + 0.07), 0.35 + H / 2, 0),
            );
          for (const k of [-1, 1])
            B.add(
              'moss',
              knead(rbox(W + 0.42, 0.1, 0.36, 0.04), 0.05, 5, k + 3),
              '#c29a55',
              xf(0, 0.62 + H, k * 0.13, k * 0.55),
            );
        });
        for (let i = 0; i < n; i++)
          ms.push(
            base
              .clone()
              .multiply(
                xf(
                  ((i % cols) - (cols - 1) / 2) * s,
                  0.42 + H - s * (Math.floor(i / cols) + 0.5) - 0.01,
                  0.07,
                  -0.12,
                  0,
                  (((i * 37) % 7) - 3) * 0.03,
                ),
              ),
          );
        inst(
          g,
          paint(rbox(0.098, 0.086, 0.05, 0.018), white),
          M.clay,
          ms,
          (i) =>
            '#' +
            C(TOOL[data.tools[i]] || '#b9ad98')
              .lerp(C('#e6d6b2'), data.ages[i] <= 3 ? 0 : data.ages[i] <= 14 ? 0.45 : 0.75)
              .getHexString(),
        );
      }
      // Galeria: varal com as imagens das entregas
      {
        const a = spot({ x: pad.torre.x - 0.85, z: pad.torre.z + 3.15 }),
          b = spot({ x: pad.torre.x + 1.15, z: pad.torre.z + 1.9 }),
          pics = data.deliver.filter((d) => d.thumb).slice(0, 4),
          top = 1.75,
          rot = Math.atan2(-(b.z - a.z), b.x - a.x);
        for (const p of [a, b])
          B.add(
            'wood',
            knead(cyl(0.05, 0.07, top + 0.15, 8), 0.03, 4, p.x),
            WOOD,
            xf(p.x, p.y + top / 2, p.z),
          );
        const mid = [lerp(a.x, b.x, 0.5), lerp(a.y, b.y, 0.5) + top - 0.16, lerp(a.z, b.z, 0.5)];
        B.add('wood', tube([[a.x, a.y + top, a.z], mid, [b.x, b.y + top, b.z]], 0.014, 14, 5), WOOD_L);
        pics.forEach((d, i) => {
          const t = (i + 0.6) / (pics.length + 0.2),
            sag = 0.16 * 4 * t * (1 - t),
            m = xf(
              lerp(a.x, b.x, t),
              lerp(a.y, b.y, t) + top - sag,
              lerp(a.z, b.z, t),
              0,
              rot,
              (i % 2 ? 1 : -1) * 0.04,
            );
          out.pics.push({ m, src: d.thumb });
          B.at(m, () => B.add('wood', rbox(0.05, 0.12, 0.05, 0.015), '#b3503f', xf(0, 0.01, 0.02)));
        });
      }
      // Arquivo: uma gaveta por item da raiz; quanto mais cheia, mais aberta
      {
        const q = at(A, -1.45, 0.62),
          y = height(q.x, q.z),
          base = xf(q.x, y, q.z, 0, -0.25),
          cols = 5,
          n = Math.min(40, data.files.length),
          rows = Math.ceil(n / cols),
          w = 0.21,
          h = 0.17,
          ds = [],
          ks = [];
        B.at(base, () => {
          B.add(
            'wood',
            knead(rbox(cols * w + 0.12, rows * h + 0.12, 0.42, 0.04), 0.02, 3, 2),
            WOOD_D,
            xf(0, 0.16 + (rows * h) / 2, 0),
          );
          B.add(
            'wood',
            knead(rbox(cols * w + 0.24, 0.07, 0.54, 0.03), 0.02, 4, 6),
            WOOD_L,
            xf(0, 0.25 + rows * h, 0.01),
          );
          for (const x of [-1, 1])
            B.add('wood', rbox(0.1, 0.16, 0.34, 0.03), WOOD, xf(x * cols * w * 0.42, 0.06, 0));
          B.add('clay', cyl(0.07, 0.055, 0.12, 10), '#5b8f86', xf(-0.3, 0.34 + rows * h, 0));
        });
        for (let i = 0; i < n; i++) {
          const f = data.files[i],
            z = 0.1 + (f.dir ? Math.min(0.16, 0.03 + f.n * 0.004) : 0),
            m = base
              .clone()
              .multiply(
                xf(((i % cols) - (cols - 1) / 2) * w, 0.16 + h * (rows - 0.5 - Math.floor(i / cols)), z),
              );
          ds.push(m);
          ks.push(m.clone().multiply(xf(0, 0, 0.135)));
        }
        inst(g, paint(rbox(w * 0.88, h * 0.84, 0.25, 0.025), white), M.wood, ds, (i) =>
          data.files[i].dir ? '#c08a52' : '#e2cfa4',
        );
        inst(g, paint(ball(0.02, 1), '#d9a441'), M.clay, ks);
      }
      // Moinho: uma lanterna acesa por processo, no varal entre o quadro e a torre
      {
        const p = PLACES.ambiente,
          m = pad.moinho,
          a = [p.x + 0.95, p.y + 1.85, p.z - 0.05],
          b = [m.x - 0.25, m.y + 1.5, m.z + 0.72],
          n = Math.min(10, data.procs.length),
          mid = a.map((v, i) => (v + b[i]) / 2 - (i === 1 ? 0.22 : 0)),
          c = new THREE.CatmullRomCurve3([a, mid, b].map((q) => new THREE.Vector3(...q)));
        B.add('wood', tube([a, mid, b], 0.013, 16, 5), WOOD_D);
        B.add('wood', knead(cyl(0.045, 0.06, 1.95, 8), 0.02, 4, 2), WOOD, xf(a[0], p.y + 0.9, a[2]));
        for (let i = 0; i < n; i++) {
          const q = c.getPoint((i + 0.6) / (n + 0.2));
          B.add('wood', cyl(0.05, 0.06, 0.03, 8), WOOD_D, xf(q.x, q.y - 0.05, q.z));
          out.lamps.push(xf(q.x, q.y - 0.13, q.z, 0, 0, 0, [1, 1.25, 1]));
        }
      }
      // Carvalho: uma fita por registro de memória
      {
        const y = height(oak.x, oak.z),
          n = Math.min(200, data.mkinds.length),
          ms = [];
        for (let i = 0; i < n; i++) {
          const a = i * 2.39996,
            r = 0.75 + 1.25 * Math.sqrt((i * 0.618) % 1),
            l = 0.16 + (i % 5) * 0.05;
          ms.push(
            xf(
              oak.x + Math.cos(a) * r,
              y + 2.18 + (1 - r / 2) * 0.25 - l / 2 + (i % 3) * 0.12,
              oak.z + Math.sin(a) * r,
              0,
              a,
              0,
              [1, l, 1],
            ),
          );
        }
        inst(g, paint(new THREE.BoxGeometry(0.055, 1, 0.012), white), M.clay, ms, (i) =>
          data.mkinds[i] === 'commit' ? '#5b9a86' : ['#e2705a', '#efc15a', '#f4ead6'][i % 3],
        );
      }
    }
    // Anel de 90 dias na base: hoje na frente, o passado segue para a esquerda
    {
      const max = Math.max(...data.days, 1),
        ms = data.days.map((v, i) => {
          const a = (-i * Math.PI * 2) / 96 - 0.16,
            r = outline(a) + 0.34,
            h = 0.05 + 0.95 * Math.sqrt(v / max);
          return xf(Math.sin(a) * r, FLOOR + h / 2, Math.cos(a) * r, 0, a, 0, [1, h, 1]);
        });
      inst(g, paint(rbox(Math.min(0.26, 0.052 * outline(0)), 1, 0.24, 0.05), white), M.clay, ms, (i) =>
        data.days[i] ? (i < 7 ? '#d8693f' : '#d9a441') : '#8a6245',
      );
    }
    B.build(M, g);
    return out;
  }
  /** Quadro de avisos: esteio, moldura torta e telhadinho de palha. */
  function board(M) {
    const B = new Builder(),
      g = new THREE.Group();
    for (const [w, h, x, y, i] of [
      [1.42, 0.1, 0, 0.455, 1],
      [1.42, 0.1, 0, -0.455, 2],
      [0.1, 0.98, -0.65, 0, 3],
      [0.1, 0.98, 0.65, 0, 4],
    ])
      B.add('wood', knead(rbox(w, h, 0.11, 0.035), 0.02, 4, i), i < 3 ? WOOD_L : WOOD, xf(x, y, 0.02));
    B.add('wood', rbox(1.28, 0.9, 0.05, 0.02), WOOD_D, xf(0, 0, -0.01));
    for (const k of [-1, 1])
      B.add(
        'moss',
        knead(rbox(1.66, 0.09, 0.3, 0.035), 0.05, 5, k + 7),
        '#c29a55',
        xf(0, 0.6, k * 0.1, k * 0.6),
      );
    for (const x of [-0.6, 0.6]) B.add('clay', ball(0.022, 1), '#d9a441', xf(x, 0.455, 0.09));
    B.build(M, g);
    return g;
  }
  const postGeo = () => paint(knead(cyl(0.07, 0.09, 1, 9), 0.02, 4, 3), WOOD);

  return { PLACES, inView, TOOL, buildPlaces, board, postGeo };
}
