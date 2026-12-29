// O porte sai de threads + tarefas concluídas, então nunca encolhe. Tudo que muda de tamanho está nesta tabela.

export function fazPorte(cfg) {
  const PORTES = ['Marco', 'Uma toca', 'Três tocas', 'Vila', 'Vila grande'];
  const HARN = ['codex', 'claude', 'hermes', 'antigravity', 'pi'];
  const CFG = cfg;
  const P = CFG.porte;
  const T = [
    { K: 0.22, amp: 1.0, w: 1.7, trees: 0, hera: 0, musgo: 3 },
    { K: 0.43, amp: 2.0, w: 3.0, trees: 5, hera: 50, musgo: 7 },
    { K: 0.64, amp: 3.0, w: 4.6, trees: 12, hera: 110, musgo: 12 },
    { K: 0.87, amp: 5.1, w: 5.7, amp2: 1.75, trees: 30, hera: 230, musgo: 20 },
    { K: 1, amp: 6.9, w: 6, amp2: 2.1, trees: 44, hera: 330, musgo: 26 },
  ];
  const S = T[P],
    K = S.K;
  const [a = 'l1a', b = 'l1d', c = 'l3b'] = CFG.lares;
  /** Ids dos lotes: os harnesses que mais trabalharam no projeto moram nas primeiras tocas. */
  const LOTES = [
    [],
    [{ id: a, phi: 0, y: 1.2, s: 1.08 }],
    [
      { id: a, phi: 2, y: 1.35, s: 1.12 },
      { id: b, phi: -52, y: 1.35 },
      { id: c, phi: 55, y: 1.35 },
    ],
    [
      { id: 'l1a', phi: -68, y: 1.35 },
      { id: 'codex', phi: -25, y: 1.35, s: 1.12 },
      { id: 'claude', phi: 22, y: 1.35, s: 1.16 },
      { id: 'l2a', phi: -52, y: 3.15, s: 0.92 },
      { id: 'hermes', phi: -5, y: 3.15, s: 1.0 },
      { id: 'antigravity', phi: 44, y: 3.15, s: 1.0 },
      { id: 'l3a', phi: 4, y: 4.6, s: 0.78 },
    ],
    [
      { id: 'l1a', phi: -66, y: 1.35 },
      { id: 'codex', phi: -25, y: 1.35, s: 1.12 },
      { id: 'claude', phi: 21, y: 1.35, s: 1.16 },
      { id: 'l1d', phi: 66, y: 1.35 },
      { id: 'l2a', phi: -48, y: 3.15, s: 0.92 },
      { id: 'hermes', phi: -3, y: 3.15, s: 1.02 },
      { id: 'antigravity', phi: 44, y: 3.15, s: 1.02 },
      { id: 'l3a', phi: -32, y: 4.95, s: 0.8 },
      { id: 'l3b', phi: 24, y: 4.95, s: 0.84 },
      { id: 'back1', phi: 128, y: 1.9, s: 0.95 },
      { id: 'back2', phi: -130, y: 2.2, s: 0.95 },
    ],
  ][P];

  return { PORTES, HARN, CFG, P, S, K, LOTES };
}
