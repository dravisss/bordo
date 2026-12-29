/** Geografia do mapa de vilas: regiões, posições estáveis, estradas e tema de cada território. */

export const SEM_FICHA = '~sem';
export const RAIOS = [2.9, 5.7, 8.5, 11.8, 13.9] as const;
const FOLGA = 1.5;
const VAO = 7;
const OVAL = 1.22;

export interface Lugar {
  id: string;
  nome: string;
  regiao: string;
  porte: number;
  esc: number;
  tamanho: number;
  abertas: number;
  x: number;
  z: number;
  r: number;
}
export type Posicoes = Record<string, { x: number; z: number; regiao: string }>;
export interface Ligacao {
  a: string;
  b: string;
  peso: number;
  prova: string[];
}
export interface Estrada extends Ligacao {
  via: Array<[number, number]>;
}

export const plano = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const VAZIAS = new Set(
  'claude copy next app lab labs de do da dos das the com para template framework projects design mapa test tests open local arquivo copia'.split(
    ' ',
  ),
);
const semPrefixo = (nome: string): string => nome.replace(/^claude\s*·\s*/i, '');
const junto = (nome: string): string => plano(semPrefixo(nome)).replace(/[^a-z0-9]/g, '');
const palavras = (nome: string): string[] =>
  plano(semPrefixo(nome))
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !/^\d+$/.test(w));

/** Pasta sem ficha herda o território das fichas com que divide o nome; só com maioria clara. */
export function deduz(nome: string, fichas: Array<{ nome: string; regiao: string }>): string | null {
  const ws = palavras(nome);
  const j = junto(nome);
  if (!ws.length) return null;
  const votos = new Map<string, number>();
  const vota = (r: string, n: number) => votos.set(r, (votos.get(r) ?? 0) + n);
  for (const f of fichas) {
    const fw = palavras(f.nome);
    const fj = junto(f.nome);
    if (!fw.length) continue;
    const mesmoNome = j.length >= 6 && (fj.startsWith(j) || (fj.length >= 6 && j.startsWith(fj)));
    if (mesmoNome || (ws[0] === fw[0] && !VAZIAS.has(ws[0]!))) vota(f.regiao, 3);
    for (const w of new Set(ws)) if (w.length >= 4 && !VAZIAS.has(w) && fw.includes(w)) vota(f.regiao, 1);
  }
  votos.delete('~outros');
  const total = [...votos.values()].reduce((a, b) => a + b, 0);
  const melhor = [...votos].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0];
  return melhor && melhor[1] / total >= 0.6 ? melhor[0] : null;
}

function* espiral(passo = 0.6): Generator<[number, number]> {
  for (let i = 0; ; i++) {
    const d = passo * Math.sqrt(i);
    const t = i * 2.399963;
    yield [d * Math.sin(t), d * Math.cos(t)];
  }
}

const porOrdem = (a: Lugar, b: Lugar): number =>
  b.porte - a.porte || b.tamanho - a.tamanho || b.abertas - a.abertas || (a.id < b.id ? -1 : 1);
const familia = (p: Lugar): string => palavras(p.nome)[0] ?? p.id;

/** Quem já tem lugar fica onde está; quem chega entra perto dos seus. Altera `x` e `z`. */
export function posiciona(lugares: Lugar[], velho: Posicoes, ligacoes: Ligacao[]): void {
  const ordem = [...lugares].sort(porOrdem);
  const de = new Map(lugares.map((p) => [p.id, p.regiao]));
  const vizinhos = new Map<string, Set<string>>();
  const lacos = new Map<string, number>();
  const par = (a: string, b: string): string => (a < b ? `${a}\n${b}` : `${b}\n${a}`);
  for (const { a, b } of ligacoes) {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ] as const) {
      const s = vizinhos.get(x) ?? new Set<string>();
      s.add(y);
      vizinhos.set(x, s);
    }
    const [ra, rb] = [de.get(a), de.get(b)];
    if (ra && rb && ra !== rb) lacos.set(par(ra, rb), (lacos.get(par(ra, rb)) ?? 0) + 1);
  }

  const cabe = (x: number, z: number, p: Lugar, base: Lugar[], tol = 0): boolean =>
    base.every(
      (q) => Math.hypot(x - q.x, z - q.z) >= p.r + q.r + (q.regiao === p.regiao ? FOLGA : VAO) - tol,
    );
  const postos: Lugar[] = [];
  const pronto = new Set<Lugar>();
  const poe = (p: Lugar, x: number, z: number, base: Lugar[]) => {
    p.x = x;
    p.z = z;
    pronto.add(p);
    base.push(p);
  };
  for (const p of ordem) {
    const o = velho[p.id];
    if (o && o.regiao === p.regiao && cabe(o.x, o.z, p, postos, 0.05)) poe(p, o.x, o.z, postos);
  }

  const regioes = new Map<string, Lugar[]>();
  for (const p of ordem) regioes.set(p.regiao, [...(regioes.get(p.regiao) ?? []), p]);

  const dentro = (ps: Lugar[], base: Lugar[], cx = 0, cz = 0) => {
    for (const p of ps) {
      if (pronto.has(p)) continue;
      const irmaos = base.filter(
        (q) => q.regiao === p.regiao && (familia(q) === familia(p) || vizinhos.get(p.id)?.has(q.id)),
      );
      let melhor: [number, number, number] | null = null;
      let n = 0;
      for (const [dx, dz] of espiral()) {
        const x = cx + dx;
        const z = cz + dz;
        if (!cabe(x, z, p, base)) continue;
        const perto = irmaos.length
          ? 1.1 * Math.min(...irmaos.map((q) => Math.hypot(x - q.x, z - q.z) - q.r))
          : 0;
        const custo = Math.hypot(dx, dz) + perto;
        if (!melhor || custo < melhor[0]) melhor = [custo, x, z];
        if (++n > 260) break;
      }
      poe(p, melhor![1], melhor![2], base);
    }
  };

  const centro = new Map<string, [number, number]>();
  const novas: Array<[string, Lugar[]]> = [];
  for (const [k, ps] of regioes) {
    if (k === SEM_FICHA) continue;
    const ja = ps.filter((p) => pronto.has(p));
    const chegam = ps.filter((p) => !pronto.has(p));
    if (!ja.length) {
      novas.push([k, ps]);
      continue;
    }
    const c: [number, number] = [
      ja.reduce((s, p) => s + p.x, 0) / ja.length,
      ja.reduce((s, p) => s + p.z, 0) / ja.length,
    ];
    dentro(ps, postos, ...c);
    // sem espaço ao lado dos seus, o território inteiro muda de lugar em vez de deixar alguém ilhado
    const ilhado = chegam.some((p) =>
      ps.every((q) => q === p || Math.hypot(p.x - q.x, p.z - q.z) - p.r - q.r > VAO * 0.9),
    );
    if (ilhado) {
      for (const p of ps) pronto.delete(p);
      postos.splice(0, postos.length, ...postos.filter((p) => p.regiao !== k));
      novas.push([k, ps]);
    } else centro.set(k, c);
  }
  novas.sort((a, b) => {
    const area = (ps: Lugar[]) => ps.reduce((s, p) => s + p.r ** 2, 0);
    return area(b[1]) - area(a[1]);
  });
  for (const [k, ps] of novas) {
    const local: Lugar[] = [];
    dentro(ps, local);
    let melhor: [number, number, number] | null = null;
    let n = 0;
    for (const [ex, z] of espiral(1.5)) {
      const x = ex * OVAL;
      const livre = local.every((p) =>
        postos.every((q) => Math.hypot(p.x + x - q.x, p.z + z - q.z) >= p.r + q.r + VAO),
      );
      if (!livre) continue;
      let custo = Math.hypot(ex, z);
      for (const [o, [a, b]] of centro)
        custo += 0.35 * (lacos.get(par(k, o)) ?? 0) * Math.hypot(x - a, z - b);
      if (!melhor || custo < melhor[0]) melhor = [custo, x, z];
      if (++n > 220) break;
    }
    for (const p of local) poe(p, p.x + melhor![1], p.z + melhor![2], postos);
    centro.set(k, [melhor![1], melhor![2]]);
  }

  // pastas sem ficha ficam na borda, em volta dos territórios
  const fora = Math.max(
    0,
    ...postos.filter((p) => p.regiao !== SEM_FICHA).map((p) => Math.hypot(p.x / OVAL, p.z)),
  );
  for (const p of regioes.get(SEM_FICHA) ?? []) {
    if (pronto.has(p)) continue;
    for (const [ex, z] of espiral()) {
      if (Math.hypot(ex, z) < fora * 0.72 || !cabe(ex * OVAL, z, p, postos)) continue;
      poe(p, ex * OVAL, z, postos);
      break;
    }
  }
  for (const p of lugares) {
    p.x = Math.round(p.x * 100) / 100;
    p.z = Math.round(p.z * 100) / 100;
  }
}

class Fila {
  private a: Array<[number, number, number, number]> = [];
  get vazia(): boolean {
    return this.a.length === 0;
  }
  push(v: [number, number, number, number]): void {
    const a = this.a;
    let i = a.push(v) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p]![0] <= v[0]) break;
      a[i] = a[p]!;
      i = p;
    }
    a[i] = v;
  }
  pop(): [number, number, number, number] {
    const a = this.a;
    const topo = a[0]!;
    const v = a.pop()!;
    if (a.length) {
      let i = 0;
      for (;;) {
        let f = 2 * i + 1;
        if (f >= a.length) break;
        if (f + 1 < a.length && a[f + 1]![0] < a[f]![0]) f++;
        if (a[f]![0] >= v[0]) break;
        a[i] = a[f]!;
        i = f;
      }
      a[i] = v;
    }
    return topo;
  }
}

/** Caminho mais curto entre vilas ligadas, desviando das outras e aproveitando estrada que já existe. */
export function estradas(lugares: Lugar[], ligacoes: Ligacao[]): Estrada[] {
  const C = 1.5;
  const N = 4096;
  const M = N / 2;
  const chave = (i: number, j: number): number => (i + M) * N + j + M;
  const P = new Map(lugares.map((p) => [p.id, p]));
  const dono = new Map<number, string>();
  for (const p of lugares) {
    const k = Math.floor((p.r + 0.9) / C) + 1;
    const cx = Math.round(p.x / C);
    const cz = Math.round(p.z / C);
    for (let i = cx - k; i <= cx + k; i++)
      for (let j = cz - k; j <= cz + k; j++)
        if (Math.hypot(i * C - p.x, j * C - p.z) < p.r + 0.7) dono.set(chave(i, j), p.id);
  }
  const limite = Math.max(0, ...lugares.map((p) => Math.hypot(p.x / OVAL, p.z) + p.r)) + 2;
  const usada = new Set<number>();
  const out: Estrada[] = [];
  const ordem = [...ligacoes].sort((a, b) => b.peso - a.peso || (a.a + a.b < b.a + b.b ? -1 : 1));
  for (const l of ordem) {
    const A = P.get(l.a);
    const B = P.get(l.b);
    if (!A || !B || A === B) continue;
    const s = [Math.round(A.x / C), Math.round(A.z / C)] as const;
    const g = [Math.round(B.x / C), Math.round(B.z / C)] as const;
    const fim = chave(...g);
    const custo = new Map([[chave(...s), 0]]);
    const veio = new Map<number, number>();
    const fila = new Fila();
    fila.push([0, 0, ...s]);
    while (!fila.vazia) {
      const [, c, i, j] = fila.pop();
      const n = chave(i, j);
      if (n === fim) break;
      if (c > (custo.get(n) ?? Infinity)) continue;
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const x = i + di;
          const y = j + dj;
          const m = chave(x, y);
          const d = dono.get(m);
          if ((d && d !== l.a && d !== l.b) || Math.hypot((x * C) / OVAL, y * C) > limite) continue;
          const e = c + Math.hypot(di, dj) * (usada.has(m) ? 0.4 : 1);
          if (e >= (custo.get(m) ?? Infinity)) continue;
          custo.set(m, e);
          veio.set(m, n);
          fila.push([e + 0.4 * Math.hypot(x - g[0], y - g[1]), e, x, y]);
        }
    }
    if (!veio.has(fim)) continue;
    const via: Array<[number, number]> = [];
    for (let n: number | undefined = fim; n !== undefined; n = veio.get(n)) {
      const x = (Math.floor(n / N) - M) * C;
      const z = ((n % N) - M) * C;
      const d = dono.get(n);
      const p = d ? P.get(d) : undefined;
      if (p && Math.hypot(x - p.x, z - p.z) <= p.r - 1.2) continue;
      usada.add(n);
      via.push([x, z]);
    }
    out.push({ ...l, via: via.reverse() });
  }
  return out;
}

// O tema só ajuda a reconhecer o território; não mede nada. A ordem é a de habitats.js.
export const TEMAS = {
  trigal: 'Trigal',
  cerejeiras: 'Cerejeiras',
  vulcao: 'Vulcão',
  neve: 'Neve',
  dunas: 'Dunas',
  cogumelos: 'Cogumelos',
  canion: 'Cânion',
  laguna: 'Laguna',
  lavanda: 'Lavanda',
  outono: 'Outono',
  pinheiral: 'Pinheiral',
  cha: 'Campos de chá',
  oliveiras: 'Oliveiras',
  pedreira: 'Pedreira',
  cristais: 'Cristais',
  selva: 'Selva',
  flores: 'Campo de flores',
  charneca: 'Charneca',
  savana: 'Savana',
  pantano: 'Pântano',
  arrozal: 'Arrozal',
  pirata: 'Ilha pirata',
} as const;
export type Tema = keyof typeof TEMAS;
export const ehTema = (t: unknown): t is Tema => typeof t === 'string' && Object.hasOwn(TEMAS, t);
const TODOS = Object.keys(TEMAS) as Tema[];
const PISTAS: Array<[RegExp, Tema]> = [
  [/produto|entrega/, 'trigal'],
  [/pessoal|musica|familia/, 'cerejeiras'],
  [/agente|autonom|automac/, 'vulcao'],
  [/^pesquisa|ciencia/, 'neve'],
  [/^ia\b|inteligencia/, 'dunas'],
  [/jogo|game/, 'cogumelos'],
  [/organiza|gestao|governan/, 'canion'],
  [/target teal|pirata/, 'pirata'],
  [/cartograf|astrolab|mapa/, 'lavanda'],
  [/educa|aula|curso/, 'outono'],
  [/saude|algoritmo/, 'cha'],
  [/^trabalho/, 'pinheiral'],
  [/cliente|consultoria/, 'oliveiras'],
  [/ferramenta|infra/, 'pedreira'],
  [/experiment|laborat/, 'cristais'],
  [/^outros/, 'selva'],
  [/clube|comunidade|evento/, 'flores'],
];

export interface RegiaoBase {
  id: string;
  nome: string;
  n: number;
  x: number;
  z: number;
}
/** Escolha da pessoa > tema que o território já tinha > o que combina com o nome > o menos usado e mais longe. */
export function escolheTemas(
  regioes: RegiaoBase[],
  escolhidos: Record<string, string>,
  velhos: Record<string, string>,
): Record<string, Tema> {
  const tema = new Map<string, Tema>();
  for (const g of regioes) {
    const t = escolhidos[g.id] ?? (g.id === SEM_FICHA ? 'charneca' : velhos[g.id]);
    if (ehTema(t)) tema.set(g.id, t);
  }
  const pistas = (g: RegiaoBase) => PISTAS.filter(([r]) => r.test(plano(g.nome))).map(([, t]) => t);
  const resto = regioes.filter((g) => !tema.has(g.id)).sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1));
  for (const g of resto) {
    const uso = (t: Tema) => [...tema.values()].filter((x) => x === t).length;
    let t = pistas(g).find((x) => !uso(x));
    if (!t) {
      const falta = new Set(resto.filter((o) => o !== g && !tema.has(o.id)).flatMap(pistas));
      const longe = (x: Tema) =>
        Math.min(
          999,
          ...regioes.filter((o) => tema.get(o.id) === x).map((o) => Math.hypot(o.x - g.x, o.z - g.z)),
        );
      t = TODOS.filter((x) => x !== 'charneca').sort(
        (a, b) =>
          uso(a) - uso(b) ||
          Number(falta.has(a)) - Number(falta.has(b)) ||
          longe(b) - longe(a) ||
          TODOS.indexOf(a) - TODOS.indexOf(b),
      )[0]!;
    }
    tema.set(g.id, t);
  }
  return Object.fromEntries(tema);
}
