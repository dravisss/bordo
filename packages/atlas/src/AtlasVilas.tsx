import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  Info,
  Map as MapaPlano,
  MapPin,
  Maximize2,
  Mountain,
  PanelLeft,
  X,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type {
  DeliverableItem,
  EnvironmentSnapshot,
  MemoryEdge,
  MemoryFact,
  ProcessInfo,
  Project,
  SessionRecord,
  TaskItem,
} from '@bordo/domain';
import { BordoPopover, Button, EmptyState, EntityRow, cx } from '@bordo/ui';
import type { GraphEdge, GraphResult, Relation } from './original/types';
import { shortDay, dayString } from './original/time';
import type { Snapshot } from './universeModel';
import { hasFilters, matchesProject, type Filters } from './original/model';
import type { Lens } from './original/state';
import {
  forma,
  montaMapa,
  parado,
  PARADO_DIAS,
  posicoesDe,
  RELEVOS,
  situaAgentes,
  type Agente,
  type Agentes,
  type EstadoAgente,
  type Mapa,
  type Relevo,
  type SinalAgente,
  type Territorio,
  type Vila,
} from './vilas/dados';
import { abertasPorProjeto, eventosDesde, prazoTxt, type Evento } from './vilas/acompanha';
import { Ligacoes } from './vilas/PainelLigacoes';
import {
  chaveLigacao,
  liga,
  mudancasDe,
  ORDEM_TIPOS,
  soTipos,
  temasComuns,
  TIPOS,
  type Ligado,
  type TipoLigacao,
} from './vilas/ligacoes';
import { Interior, type Dentro } from './vilas/Interior';
import { publicaMapa } from './vilas/conversa';
import type { ImpactoNoMapa } from './vilas/impacto';
import { ateODia, mapaDoDia } from './vilas/passado';
import { Amostra, SeletorDeTema } from './vilas/SeletorDeTema';
import { plano, SEM_FICHA, TEMAS, type Posicoes, type Tema } from './vilas/geografia';
import {
  desfazMudanca,
  mudaTerritorio,
  type GuardaTerritorio,
  type Mudanca,
  type PedidoAtlas,
} from './vilas/territorio';
import { COR, criaMotor, type Destaque, type Fio, type Motor } from './vilas/motor.js';
import { Cartao, type AcoesDoProjeto } from './vilas/Cartao';
import { BARRA, FLUTUA, type Gaveta } from './vilas/estilo';
import './vilas/vilas.css';

const POSICOES = 'bordo:atlas-vilas:posicoes:v1';
const TEMAS_AUTO = 'bordo:atlas-vilas:temas:v1';
const RELEVO = 'bordo:atlas-vilas:relevo:v1';
const VISITA = 'bordo:atlas-vilas:visita:v1';
const ARRASTA = 'application/x-bordo-projeto';

const NOMES: Record<string, string> = {
  codex: 'Codex',
  claude: 'Claude',
  hermes: 'Hermes',
  antigravity: 'Antigravity',
  pi: 'Pi',
};
const FAZ: Record<EstadoAgente, string> = {
  executa: 'executando',
  escreve: 'escrevendo',
  pensa: 'pensando',
  parou: 'parou no meio',
  espera: 'terminou, espera você',
  descansa: 'descansando',
};
const primeira = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const PORTES = ['Marco', 'Uma toca', 'Três tocas', 'Vila', 'Vila grande'];
const TRABALHA = new Set<EstadoAgente>(['executa', 'escreve', 'pensa']);

function le<T>(chave: string, padrao: T): T {
  try {
    return (JSON.parse(localStorage.getItem(chave) ?? 'null') as T) ?? padrao;
  } catch {
    return padrao;
  }
}
function grava(chave: string, valor: unknown): void {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch {
    // sem espaço local, o mapa só recalcula na próxima vez
  }
}
const pl = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const ha = (t: number): string => {
  const s = Math.max(0, Date.now() / 1000 - t);
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86_400) return `há ${Math.floor(s / 3600)} h`;
  return `há ${pl(Math.floor(s / 86_400), 'dia', 'dias')}`;
};
const haCurto = (t: number): string => {
  const s = Math.max(0, Date.now() / 1000 - t);
  return s < 60
    ? 'agora'
    : s < 3600
      ? `${Math.floor(s / 60)} min`
      : s < 86_400
        ? `${Math.floor(s / 3600)} h`
        : `${Math.floor(s / 86_400)} d`;
};
const mexidoTxt = (v: Vila): string =>
  v.mexido === null
    ? 'sem registro'
    : v.mexido < 1
      ? 'mexido hoje'
      : `mexido há ${pl(v.mexido, 'dia', 'dias')}`;
const noturno = (): boolean => {
  const el = document.documentElement;
  return el.getAttribute('data-theme') === 'dark' || el.classList.contains('dark');
};

/** Última visita: só conta como outra visita depois de 4 horas longe. */
function ultimaVisita(): number | null {
  const m = le<{ visto?: number; antes?: number }>(VISITA, {});
  const agora = Date.now() / 1000;
  if (m.visto && agora - m.visto > 4 * 3600) m.antes = m.visto;
  m.visto = agora;
  grava(VISITA, m);
  return m.antes ?? null;
}

type Aba = 'agora' | 'mudou' | 'parados' | 'territorios' | 'ligacoes';
const SEM_TAG = new Set(ORDEM_TIPOS.filter((t) => t !== 'tag'));
type Prazo = '24 h' | '7 dias' | 'Última visita';
const ABA_DA_LENTE: Record<Lens, Aba> = {
  eco: 'agora',
  work: 'parados',
  theme: 'territorios',
  hist: 'mudou',
};

export interface AtlasVilasProps {
  /** Grafo de hoje: define o desenho do mapa. */
  graph: GraphResult;
  /** Grafo do dia escolhido na linha do tempo; igual a `graph` no presente. */
  dia: GraphResult;
  /** Fim do dia escolhido na linha do tempo, em segundos; `null` é agora. */
  corte: number | null;
  /** Reproduzindo a linha do tempo: o desenho só é refeito quando ela para. */
  tocando?: boolean;
  relations: Relation[];
  memoryEdges: MemoryEdge[];
  /** Arestas da consulta de temas aberta na ficha. */
  consulta?: GraphEdge[];
  /** Projetos que a conversa pediu para mostrar juntos. */
  grupo?: string[] | null;
  /** Impacto pedido na conversa ou na ficha. */
  impacto?: ImpactoNoMapa | null;
  aoLimpar?: () => void;
  onUniverse?: () => Promise<unknown>;
  /** Abre a ficha de uma relação do Atlas. */
  onEdge?: (id: string) => void;
  onGraph?: (projeto: string | null) => void;
  projects: Project[];
  /** Sessões contadas nas fichas. */
  sessions: SessionRecord[];
  /** Todas as sessões, para saber de que projeto é cada agente. */
  catalog: SessionRecord[];
  tasks: TaskItem[];
  memoryFacts: MemoryFact[];
  deliverables?: DeliverableItem[];
  processes?: ProcessInfo[];
  environment?: EnvironmentSnapshot;
  /** Liga a vila por dentro: painéis do Bordo e o que ela abre. */
  dentro?: Dentro;
  /** Avisa quando a pessoa entra numa vila ou sai dela. */
  aoEntrar?: (projeto: string | null) => void;
  /** O que está aberto sobre o mundo; uma gaveta por vez. */
  gaveta: Gaveta;
  aoGaveta: (g: Gaveta) => void;
  /** Outro painel do Atlas já ocupa o lado direito. */
  coberto?: boolean;
  acoes?: AcoesDoProjeto;
  lens: Lens;
  entity: string | null;
  focus: string | null;
  filters: Filters;
  hits: Set<string> | null;
  territorios?: Record<string, string>;
  temas?: Record<string, string>;
  onEntity: (id: string | null) => void;
  onFocus: (territorio: string | null) => void;
  onAgents?: () => Promise<unknown>;
  onTerritory?: GuardaTerritorio;
  /** Guarda o tema de um território; `null` volta ao automático. */
  onTheme?: (territorio: string, tema: string | null) => Promise<void>;
  onOpenSession?: (session: SessionRecord) => void;
  onOpenTask?: (taskId: string) => void;
  onAtlasRequest?: PedidoAtlas;
  /** Onde estão os objetos 3D assados. */
  assets?: string;
}

function Pontos({ agentes }: { agentes: Agente[] }) {
  if (!agentes.length) return null;
  return (
    <span className="vilas-pts" aria-hidden="true">
      {agentes.slice(0, 4).map((a) => (
        <i key={a.h} className={`e-${a.e}`} style={{ '--c': COR[a.h] ?? '#8b7b67' } as React.CSSProperties} />
      ))}
    </span>
  );
}
const agentesTxt = (l: Agente[]): string =>
  l
    .map(
      (a) =>
        `${NOMES[a.h] ?? a.h} ${FAZ[a.e]}${a.t ? ` ${ha(a.t)}` : ''}${a.n > 1 ? ` (${a.n} sessões)` : ''}`,
    )
    .join(' · ');

function Legenda({ relevo }: { relevo: Relevo }) {
  const estados = Object.entries(FAZ) as Array<[EstadoAgente, string]>;
  return (
    <div className="space-y-3 text-[12.5px] text-ink-soft">
      <ul className="m-0 p-0 list-none space-y-1.5">
        {estados.map(([e, t]) => (
          <li key={e} className="flex items-center gap-3">
            <span className="w-5 flex justify-center">
              <Pontos agentes={[{ h: 'claude', e, t: 0, n: 1 }]} />
            </span>
            {t}
          </li>
        ))}
      </ul>
      <p className="m-0">
        {Object.entries(NOMES).map(([h, n]) => (
          <span key={h} className="inline-flex items-center gap-1.5 mr-3">
            <i className="w-2 h-2 rounded-full" style={{ background: COR[h] }} />
            {n}
          </span>
        ))}
      </p>
      <p className="m-0">Tamanho da vila: sessões mais tarefas concluídas.</p>
      <p className="m-0">Altura de projetos e territórios: {RELEVOS[relevo].mede}.</p>
      <p className="m-0">Linha em arco: ligação entre projetos; a cor é o tipo, na aba Ligações.</p>
      <p className="m-0">
        Dia passado: a sessão conta pela última mensagem, então o tamanho pode ser menor que o real.
      </p>
      <p className="m-0">Bandeira vermelha: tarefa aberta e {PARADO_DIAS} dias ou mais sem registro.</p>
      <p className="m-0">Estrada: relação registrada entre dois projetos.</p>
      <p className="m-0">O tema de cada território é só visual e não mede nada.</p>
    </div>
  );
}

const BLOQUEIO = '#c2452a';
const fiosDoImpacto = (i: ImpactoNoMapa, apontada: string | null): Fio[] => [
  ...i.sinais.slice(0, 24).map((b) => ({
    id: chaveLigacao(i.centro, b),
    a: i.centro,
    b,
    cor: TIPOS.derived.cor,
    larg: 1.9,
    traco: true,
    forte: apontada === chaveLigacao(i.centro, b),
  })),
  ...i.bloqueios.map(({ a, b }) => ({ id: chaveLigacao(a, b), a, b, cor: BLOQUEIO, larg: 3.6, forte: true })),
];
const resumoDoImpacto = (i: ImpactoNoMapa, nome: string): string =>
  `${nome}: ${
    i.bloqueados.length
      ? `bloqueia ${pl(i.bloqueados.length, 'projeto', 'projetos')}`
      : 'nenhum bloqueio declarado com outro projeto'
  }${i.sinais.length ? ` · ${pl(i.sinais.length, 'sinal', 'sinais')} sem bloqueio comprovado` : ''}`;

export function AtlasVilas({
  graph,
  dia,
  corte,
  tocando = false,
  relations,
  memoryEdges,
  consulta,
  grupo,
  impacto,
  aoLimpar,
  onUniverse,
  onEdge,
  onGraph,
  projects,
  sessions,
  catalog,
  tasks,
  memoryFacts,
  deliverables,
  processes,
  environment,
  dentro,
  aoEntrar,
  gaveta,
  aoGaveta,
  coberto,
  acoes,
  lens,
  entity,
  focus,
  filters,
  hits,
  territorios,
  temas,
  onEntity,
  onFocus,
  onAgents,
  onTerritory,
  onTheme,
  onOpenSession,
  onOpenTask,
  onAtlasRequest,
  assets = `${document.baseURI.replace(/[^/]*$/, '')}vilas/`,
}: AtlasVilasProps) {
  const palco = useRef<HTMLDivElement>(null);
  const rotulos = useRef<HTMLDivElement>(null);
  const [motor, setMotor] = useState<Motor | null>(null);
  const [montado, setMontado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [sinais, setSinais] = useState<SinalAgente[] | null>(null);
  const [abaHoje, setAba] = useState<Aba>(ABA_DA_LENTE[lens]);
  const passado = corte !== null;
  const janela = filters.windowDays ?? 14;
  // agentes e paradas só se conhecem no presente
  const aberto = gaveta === 'lista';
  // com a gaveta fechada, a aba dela não recorta o mapa
  const aba = !aberto
    ? 'agora'
    : passado && (abaHoje === 'agora' || abaHoje === 'parados')
      ? 'mudou'
      : abaHoje;
  const [relevo, setRelevo] = useState<Relevo>(() => {
    const r = le<Relevo>(RELEVO, 'tarefas');
    return RELEVOS[r] ? r : 'tarefas';
  });
  const [tipos, setTipos] = useState<Set<TipoLigacao>>(SEM_TAG);
  const [tema, setTema] = useState<string | null>(null);
  const [ligacao, setLigacao] = useState<string | null>(null);
  const [apontada, setApontada] = useState<string | null>(null);
  const [prazo, setPrazo] = useState<Prazo>('24 h');
  const raiz = useRef<HTMLDivElement>(null);
  const [tamanho, setTamanho] = useState({ w: 1000, h: 600 });
  // em tela estreita as gavetas sobem de baixo, ainda por cima do mundo
  const aoLado = tamanho.w >= 760;
  const [verMais, setVerMais] = useState<Set<string>>(new Set());
  const [planta, setPlanta] = useState(false);
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const [movendo, setMovendo] = useState<string | null>(null);
  const [mira, setMira] = useState<string | null>(null);
  const [sobreTerra, setSobreTerra] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [aviso, setAviso] = useState<{
    texto: string;
    mudanca?: Mudanca;
    tema?: { id: string; nome: string; anterior: string | null };
    erro?: boolean;
  } | null>(null);
  const [visita] = useState(ultimaVisita);
  const memoria = useRef({
    posicoes: le<Posicoes>(POSICOES, {}),
    temas: le<Record<string, string>>(TEMAS_AUTO, {}),
  });

  // --- dados
  const mapaHoje: Mapa = useMemo(() => {
    const m = montaMapa({
      graph,
      projects,
      sessions,
      tasks,
      memoryFacts,
      deliverables,
      processes,
      territorios,
      temas,
      posicoes: memoria.current.posicoes,
      temasAnteriores: memoria.current.temas,
      relevo,
    });
    const automaticos = Object.fromEntries(
      m.territorios.filter((g) => !temas?.[g.id]).map((g) => [g.id, g.tema]),
    );
    memoria.current = {
      posicoes: { ...memoria.current.posicoes, ...posicoesDe(m) },
      temas: { ...memoria.current.temas, ...automaticos },
    };
    return m;
  }, [graph, projects, sessions, tasks, memoryFacts, deliverables, processes, territorios, temas, relevo]);
  const mapa: Mapa = useMemo(
    () =>
      corte === null
        ? mapaHoje
        : mapaDoDia(
            { graph, projects, sessions, tasks, memoryFacts, territorios, temas, relevo },
            dia,
            mapaHoje,
            corte,
          ),
    [mapaHoje, corte, dia, graph, projects, sessions, tasks, memoryFacts, territorios, temas, relevo],
  );
  useEffect(() => grava(RELEVO, relevo), [relevo]);
  useEffect(() => {
    grava(POSICOES, memoria.current.posicoes);
    grava(TEMAS_AUTO, memoria.current.temas);
  }, [mapaHoje]);

  const vilas = useMemo(() => new Map(mapa.vilas.map((v) => [v.id, v])), [mapa]);
  const terras = useMemo(() => new Map(mapa.territorios.map((g) => [g.id, g])), [mapa]);
  const agentes: Agentes | null = useMemo(
    () => (sinais && !passado ? situaAgentes(sinais, projects, catalog) : null),
    [sinais, passado, projects, catalog],
  );
  const de = useCallback((v: Vila): Agente[] => agentes?.[v.id] ?? [], [agentes]);
  const no = entity ? graph.nodes.find((n) => n.id === entity) : undefined;
  const sel = vilas.get(entity ?? '') ?? vilas.get(no?.project_id ?? '') ?? null;

  useEffect(() => {
    const t = window.setInterval(() => !document.hidden && ultimaVisita(), 60_000);
    return () => window.clearInterval(t);
  }, []);

  // --- agentes ao vivo: só enquanto a vista está à mostra
  const pedeAgentes = useRef(onAgents);
  pedeAgentes.current = onAgents;
  useEffect(() => {
    if (!onAgents) return;
    let vivo = true;
    let timer = 0;
    const puxa = async () => {
      if (!document.hidden) {
        const r = (await pedeAgentes.current?.().catch(() => null)) as
          { ok?: boolean; agents?: SinalAgente[] } | null | undefined;
        if (!vivo) return;
        setSinais(r?.ok && Array.isArray(r.agents) ? r.agents : null);
      }
      if (vivo) timer = window.setTimeout(puxa, 5000);
    };
    void puxa();
    return () => {
      vivo = false;
      window.clearTimeout(timer);
    };
  }, [!!onAgents]);

  // --- o que mudou
  const desde = passado
    ? corte - janela * 86_400
    : prazo === '24 h'
      ? mapa.agora - 86_400
      : prazo === '7 dias'
        ? mapa.agora - 7 * 86_400
        : (visita ?? mapa.agora - 86_400);
  const eventos = useMemo(() => {
    const d = corte === null ? { sessions, tasks } : ateODia({ sessions, tasks, memoryFacts: [] }, corte);
    return eventosDesde(d.sessions, d.tasks, desde);
  }, [sessions, tasks, desde, corte]);
  const pendentes = useMemo(() => abertasPorProjeto(tasks), [tasks]);
  const conversas = useMemo(() => new Map(catalog.map((s) => [s.uid, s])), [catalog]);

  // --- filtros, busca, foco e linha do tempo do Atlas
  const presentes = useMemo(() => {
    const agora = passado && dia.meta.at ? new Date(dia.meta.at) : new Date();
    const deTarefa = new Map(dia.nodes.map((n) => [n.id, n.project_id ?? n.id]));
    const achados = hits && new Set([...hits].map((id) => deTarefa.get(id) ?? id));
    // território em foco que deixou de existir não é constelação: não filtra nada
    const constelacao = focus && !terras.has(focus) && !/^(cat:|~)/.test(focus) ? focus : null;
    if (!hasFilters(filters) && !achados && !constelacao && !passado) return null;
    return new Set(
      dia.nodes
        .filter(
          (n) =>
            n.type === 'project' &&
            matchesProject(n, filters, agora) &&
            (!achados || achados.has(n.id)) &&
            (!constelacao || n.constellations.includes(constelacao)),
        )
        .map((n) => n.id),
    );
  }, [dia, passado, filters, hits, focus, terras]);
  const passa = useCallback((v: Vila) => !presentes || presentes.has(v.id), [presentes]);

  // --- ligações entre projetos: relações do Bordo, memória e Graphiti
  const [graphiti, setGraphiti] = useState<{
    estado: 'carregando' | 'pronto' | 'falhou' | 'sem';
    dados?: Snapshot;
  }>({
    estado: onUniverse ? 'carregando' : 'sem',
  });
  const pedeGraphiti = useRef(onUniverse);
  pedeGraphiti.current = onUniverse;
  const leGraphiti = useRef(0);
  const buscaGraphiti = useCallback(async () => {
    if (!pedeGraphiti.current) return setGraphiti({ estado: 'sem' });
    const vez = ++leGraphiti.current;
    setGraphiti((g) => ({ ...g, estado: 'carregando' }));
    const r = (await pedeGraphiti.current().catch(() => null)) as (Snapshot & { error?: unknown }) | null;
    if (vez !== leGraphiti.current) return;
    if (r && !r.error && Array.isArray(r.projects) && Array.isArray(r.mentions))
      setGraphiti({ estado: 'pronto', dados: r });
    else setGraphiti((g) => ({ ...g, estado: 'falhou' }));
  }, []);
  useEffect(() => {
    void buscaGraphiti();
    return () => void leGraphiti.current++;
  }, [buscaGraphiti, !!onUniverse]);
  const todas = useMemo(
    () =>
      liga({
        snapshot: graphiti.dados,
        projects,
        sessions,
        relations,
        memory: memoryEdges,
        consulta,
        corte,
      }).filter((l) => vilas.has(l.a) && vilas.has(l.b)),
    [graphiti.dados, projects, sessions, relations, memoryEdges, consulta, corte, vilas],
  );
  const temasEmComum = useMemo(() => temasComuns(todas), [todas]);
  const temaAceso = temasEmComum.find((t) => t.id === tema && tipos.has(t.tipo));
  const doRecorte = useMemo(
    () =>
      todas.filter(
        (l) =>
          (!sel || l.a === sel.id || l.b === sel.id) &&
          (!presentes || (presentes.has(l.a) && presentes.has(l.b))),
      ),
    [todas, sel, presentes],
  );
  const ligados = useMemo(() => {
    const l = soTipos(doRecorte, tipos);
    return temaAceso && !sel
      ? l.filter((x) => x.provas.some((p) => p.kind === temaAceso.tipo && p.label === temaAceso.nome))
      : l;
  }, [doRecorte, tipos, temaAceso, sel]);
  const contagemTipos = useMemo(() => {
    const m: Partial<Record<TipoLigacao, number>> = {};
    for (const l of doRecorte) for (const t of l.tipos) m[t] = (m[t] ?? 0) + 1;
    return m;
  }, [doRecorte]);
  const aberta = ligacao && aba === 'ligacoes' ? ligados.find((l) => l.id === ligacao) : undefined;
  const desenhadas = useMemo(() => {
    if (aberta) return [aberta];
    // fora da aba, só as do projeto escolhido: linha demais esconde o mapa
    return aba === 'ligacoes' ? ligados.slice(0, sel ? 24 : 30) : sel ? ligados.slice(0, 8) : [];
  }, [aba, ligados, sel, aberta]);
  // --- pedido da conversa: um grupo de projetos ou o impacto de um deles
  const pedido = useMemo(() => {
    const ids = impacto ? [impacto.centro, ...impacto.bloqueados, ...impacto.sinais] : (grupo ?? []);
    const l = ids.filter((id) => vilas.has(id));
    return l.length ? l : null;
  }, [grupo, impacto, vilas]);
  const fios: Fio[] = useMemo(
    () =>
      impacto && !aberta
        ? fiosDoImpacto(impacto, apontada)
        : desenhadas.map((l) => {
            const forte = l.id === aberta?.id || l.id === apontada;
            const tipo = l.tipos[0]!;
            return {
              id: l.id,
              a: l.a,
              b: l.b,
              cor: TIPOS[tipo].cor,
              larg: (l.forca >= 8 ? 3.4 : l.forca >= 4 ? 2.6 : 1.9) + (forte ? 2.4 : 0),
              traco: tipo === 'tag' || tipo === 'consulta',
              forte,
            };
          }),
    [desenhadas, aberta, apontada, impacto],
  );
  useEffect(() => setLigacao(null), [sel?.id]);

  const destaque: Destaque = useMemo(() => {
    const deAba =
      pedido && !aberta
        ? mapa.vilas.filter((v) => pedido.includes(v.id))
        : aba === 'parados'
          ? mapa.vilas.filter(parado)
          : aba === 'mudou'
            ? mapa.vilas.filter((v) => eventos.has(v.id))
            : aba === 'ligacoes' && (aberta || sel || temaAceso)
              ? mapa.vilas.filter((v) =>
                  aberta
                    ? v.id === aberta.a || v.id === aberta.b
                    : sel
                      ? v.id === sel.id || desenhadas.some((l) => l.a === v.id || l.b === v.id)
                      : temaAceso!.projetos.has(v.id),
                )
              : null;
    const pontas = new Set(desenhadas.slice(0, sel || aberta ? 24 : 14).flatMap((l) => [l.a, l.b]));
    const acesos = (deAba ?? mapa.vilas).filter(passa).map((v) => v.id);
    const todos = !!deAba || (!!presentes && !passado);
    // com um recorte ligado, o nome dos projetos dele vem antes do nome dos territórios
    const peso = (v: Vila) =>
      (todos ? 6000 : pontas.has(v.id) ? 3000 : 0) +
      (aba === 'parados' ? v.abertas * 400 : aba === 'mudou' ? (eventos.get(v.id)?.length ?? 0) * 100 : 0);
    return {
      on: deAba || presentes ? new Set(acesos) : null,
      peso: Object.fromEntries(mapa.vilas.map((v) => [v.id, peso(v)])),
      todos,
      nomes: pontas,
    };
  }, [aba, mapa, eventos, passa, presentes, passado, desenhadas, aberta, sel, temaAceso, pedido]);

  // --- motor 3D
  const cobre = useRef({ esquerda: 0, direita: 0, baixo: 0 });
  cobre.current = {
    esquerda: aberto && aoLado ? 372 : 0,
    direita: aoLado && (coberto ? true : sel && !gaveta) ? (coberto ? 392 : 312) : 0,
    baixo:
      gaveta === 'tempo'
        ? passado
          ? 118
          : 92
        : !aoLado && (aberto || coberto || sel)
          ? Math.round(tamanho.h * 0.4)
          : 0,
  };
  const vivos = useRef({ agentes, destaque, sel: sel?.id ?? null, movendo, fios, pedido });
  vivos.current = { agentes, destaque, sel: sel?.id ?? null, movendo, fios, pedido };
  const comandos = useRef<{
    destino: (g: string) => void;
    regiao: (g: string) => void;
    fio: (id: string) => void;
  }>(null!);
  // --- vila por dentro: só no presente e só do projeto escolhido
  const [visitando, setVisitando] = useState<string | null>(null);
  const visitado = visitando ? projects.find((p) => p.id === visitando) : undefined;
  const visita3d = !passado && dentro && visitado && sel?.id === visitando ? sel : null;
  const avisaEntrada = useRef(aoEntrar);
  avisaEntrada.current = aoEntrar;
  const entra = (id: string) => {
    if (!dentro || passado || !projects.some((p) => p.id === id)) return;
    onEntity(id);
    setVisitando(id);
    avisaEntrada.current?.(id);
  };
  const entraRef = useRef(entra);
  entraRef.current = entra;
  const estavaDentro = useRef(false);
  useEffect(() => {
    if (visita3d) estavaDentro.current = true;
    else if (estavaDentro.current) {
      estavaDentro.current = false;
      avisaEntrada.current?.(null);
      setVisitando(null);
    }
    motor?.pausa(!!visita3d);
  }, [motor, !!visita3d]);
  const aoEscolher = useRef(onEntity);
  aoEscolher.current = onEntity;
  useEffect(() => {
    if (!palco.current || !rotulos.current) return;
    let morto = false;
    let m: Motor | null = null;
    criaMotor({
      palco: palco.current,
      rotulos: rotulos.current,
      assets,
      livre: () => {
        const w = palco.current?.clientWidth ?? 1;
        const h = palco.current?.clientHeight ?? 1;
        // a conversa aberta cobre um lado do mapa: o que ela pediu fica no pedaço à vista
        const conversa = document.querySelector('[data-bordo-assistant]')?.getBoundingClientRect();
        const sobra = conversa ? conversa.left - palco.current!.getBoundingClientRect().left : w;
        const direita = sobra >= 260 ? Math.min(w, sobra) : w;
        // o mundo passa por baixo dos painéis; a câmera só centra no pedaço à vista
        const c = cobre.current;
        return [
          18 + c.esquerda,
          BARRA,
          Math.max(c.esquerda + 220, Math.min(direita, w - c.direita) - 18),
          h - Math.max(c.baixo, vivos.current.pedido ? 84 : 28),
        ];
      },
      ao: {
        projeto: (id) => aoEscolher.current(id),
        entra: (id) => entraRef.current(id),
        fio: (id) => comandos.current.fio(id),
        regiao: (id) => comandos.current.regiao(id),
        mira: setMira,
        destino: (id) => comandos.current.destino(id),
      },
    })
      .then((novo) => {
        if (morto) return novo.fim();
        m = novo;
        novo.noite(noturno());
        setMotor(novo);
      })
      .catch((erro) => {
        console.error('Atlas em vilas: 3D indisponível', erro);
        if (!morto) setFalha('Este Mac não conseguiu abrir o mapa em 3D.');
      });
    return () => {
      morto = true;
      m?.fim();
    };
  }, [assets]);

  useEffect(() => {
    if (!motor) return;
    const obs = new MutationObserver(() => motor.noite(noturno()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => obs.disconnect();
  }, [motor]);

  const desenho = useRef<string | null>(null);
  const focado = useRef<string | null>(null);
  const segue = useRef({ id: '', ate: 0 });
  const acompanha = (id: string) => (segue.current = { id, ate: Date.now() + 15_000 });
  useEffect(() => {
    if (!motor) return;
    const f = forma(mapa);
    if (desenho.current === f || (tocando && desenho.current)) {
      motor.atualiza(mapa);
      return;
    }
    let atual = true;
    // um respiro antes da parte pesada, para a tela mostrar que está montando
    const timer = window.setTimeout(
      () => {
        const v = vivos.current;
        motor
          .monta(mapa, { agentes: v.agentes, filtro: v.destaque, sel: v.sel, fios: v.fios })
          .then((ok) => {
            // mesmo se já houver dados mais novos a caminho, o que está na tela é este desenho
            if (ok) desenho.current = f;
            if (!ok || !atual) return;
            motor.agentes(vivos.current.agentes);
            motor.filtra(vivos.current.destaque);
            motor.liga(vivos.current.fios);
            // a câmera acompanha o projeto que acabou de mudar, mesmo se os dados recarregarem no meio
            const { id, ate } = segue.current;
            motor.escolhe(vivos.current.sel, id === vivos.current.sel && Date.now() < ate);
            motor.mover(!!vivos.current.movendo);
            setMontado(true);
          })
          .catch((erro) => {
            console.error('Atlas em vilas: montagem falhou', erro);
            if (atual) setFalha('Não foi possível montar o mapa.');
          });
        // em dia passado espera a pessoa largar o controle antes de refazer o relevo
      },
      passado ? 320 : 30,
    );
    return () => {
      atual = false;
      window.clearTimeout(timer);
    };
  }, [motor, mapa, tocando, passado]);

  const vistos = JSON.stringify(
    agentes && Object.entries(agentes).map(([k, l]) => [k, l.map((a) => a.h + a.e + a.n)]),
  );
  useEffect(() => motor?.agentes(vivos.current.agentes), [motor, vistos]);
  useEffect(() => motor?.filtra(destaque), [motor, destaque]);
  useEffect(() => motor?.liga(fios), [motor, fios]);
  useEffect(() => {
    if (aberta) motor?.par(aberta.a, aberta.b);
  }, [motor, aberta?.id]);
  useEffect(() => {
    motor?.escolhe(sel?.id ?? null, montado);
  }, [motor, sel?.id, montado]);
  useEffect(() => {
    if (!motor || !montado) return;
    const g = focus && terras.has(focus) ? focus : null;
    motor.foca(g);
    if (g && g !== focado.current) motor.regiao(g);
    focado.current = g;
  }, [motor, montado, focus, terras]);
  const chavePedido = pedido?.join();
  useEffect(() => {
    // um pedido da conversa se vê no mapa: sai da vila
    if (chavePedido) setVisitando(null);
    // depois do voo até o projeto, para a câmera terminar com todos à vista
    if (montado && pedido && pedido.length > 1) motor?.grupo(pedido);
  }, [motor, montado, chavePedido]);
  useEffect(
    () =>
      publicaMapa({
        territorios: mapaHoje.territorios
          .filter((g) => g.id !== SEM_FICHA)
          .map((g) => ({
            id: g.id,
            nome: g.nome,
            tema: g.tema,
            escolhido: temas?.[g.id] ?? null,
            projetos: mapaHoje.vilas.filter((v) => v.regiao === g.id).map((v) => v.id),
          })),
        projeto: sel?.id ?? null,
        territorio: focus,
      }),
    [mapaHoje, temas, sel?.id, focus],
  );
  useEffect(() => () => publicaMapa(null), []);
  useEffect(() => motor?.mover(!!movendo), [motor, movendo]);
  useEffect(() => {
    const obs = new ResizeObserver(
      ([e]) => e && setTamanho({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    obs.observe(raiz.current!);
    return () => obs.disconnect();
  }, []);
  useEffect(() => setAba(ABA_DA_LENTE[lens]), [lens]);

  // --- mudar de território
  const podeMudar = !!onTerritory && !passado;
  const muda = useCallback(
    async (id: string, para: string) => {
      const v = vilas.get(id);
      setMovendo(null);
      setSobreTerra(null);
      if (!v || !onTerritory || gravando || para === SEM_FICHA || v.regiao === para) return;
      setGravando(true);
      setAviso({ texto: `Levando ${v.nome} para ${terras.get(para)?.nome ?? para}…` });
      acompanha(id);
      onEntity(id);
      onFocus(null);
      try {
        const m = await mudaTerritorio(v, para, territorios?.[id] ?? null, onTerritory, onAtlasRequest);
        // categoria só é território com 3 projetos ou mais: avisa quando esta saída desfaz uma
        const some =
          v.regiao.startsWith('cat:') && graph.groups.find((g) => g.key === v.regiao)?.members.length === 3;
        setAviso({
          texto: `${v.nome} agora fica em ${terras.get(para)?.nome ?? para}${
            some ? `. ${terras.get(v.regiao)?.nome} ficou com 2 projetos e se juntou a Outros` : ''
          }`,
          mudanca: { ...m, deNome: terras.get(v.regiao)?.nome },
        });
      } catch (erro) {
        setAviso({
          erro: true,
          texto: `${v.nome} continua onde estava. ${erro instanceof Error ? erro.message : ''}`.trim(),
        });
      } finally {
        setGravando(false);
      }
    },
    [vilas, terras, graph, territorios, onTerritory, onAtlasRequest, onEntity, onFocus, gravando],
  );
  const automatico = async (v: Vila) => {
    if (!onTerritory) return;
    acompanha(v.id);
    try {
      await onTerritory(v.id, null);
      setAviso({
        texto: `${v.nome} volta a seguir a ficha do Bordo`,
        mudanca: {
          projeto: v.id,
          nome: v.nome,
          de: v.regiao,
          deNome: terras.get(v.regiao)?.nome,
          para: '',
          escolhaAnterior: territorios?.[v.id] ?? null,
        },
      });
    } catch {
      setAviso({ erro: true, texto: 'O Bordo não confirmou a mudança.' });
    }
  };
  const desfaz = async (m: Mudanca) => {
    if (!onTerritory) return;
    setGravando(true);
    setAviso({ texto: `Desfazendo a mudança de ${m.nome}…` });
    acompanha(m.projeto);
    try {
      await desfazMudanca(m, onTerritory, onAtlasRequest);
      setAviso({ texto: `${m.nome} voltou para ${m.deNome ?? 'o território anterior'}` });
    } catch {
      setAviso({ erro: true, texto: 'O Bordo não confirmou a volta. Tente de novo.', mudanca: m });
    } finally {
      setGravando(false);
    }
  };
  useEffect(() => {
    if (!aviso || gravando) return;
    const t = window.setTimeout(() => setAviso(null), aviso.mudanca || aviso.tema ? 15_000 : 6000);
    return () => window.clearTimeout(t);
  }, [aviso, gravando]);
  useEffect(() => {
    if (!movendo) return;
    const sai = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setMovendo(null);
    };
    // antes dos outros: Esc cancela a mudança sem largar o projeto
    window.addEventListener('keydown', sai, true);
    return () => window.removeEventListener('keydown', sai, true);
  }, [movendo]);

  const abreTerra = (id: string) => {
    setAba('territorios');
    setAbertas(new Set([id]));
    onFocus(focus === id ? null : id);
  };
  comandos.current = {
    destino: (g) => void (movendo && muda(movendo, g)),
    regiao: abreTerra,
    fio: (id) => {
      setAba('ligacoes');
      aoGaveta('lista');
      setLigacao(id);
    },
  };

  // --- tema do território
  const trocaTema = async (g: Territorio, tema: string | null) => {
    if (!onTheme || gravando || temas?.[g.id] === tema || (!tema && !temas?.[g.id])) return;
    const anterior = temas?.[g.id] ?? null;
    setGravando(true);
    try {
      await onTheme(g.id, tema);
      setAviso({
        texto: tema ? `${g.nome} agora é ${TEMAS[tema as Tema]}` : `${g.nome} voltou ao tema automático`,
        tema: { id: g.id, nome: g.nome, anterior },
      });
    } catch {
      setAviso({ erro: true, texto: `O Bordo não confirmou o tema de ${g.nome}.` });
    } finally {
      setGravando(false);
    }
  };
  const desfazTema = async (x: { id: string; nome: string; anterior: string | null }) => {
    setGravando(true);
    try {
      await onTheme?.(x.id, x.anterior);
      setAviso({ texto: `Tema de ${x.nome} restaurado` });
    } catch {
      setAviso({ erro: true, texto: 'O Bordo não confirmou a volta. Tente de novo.', tema: x });
    } finally {
      setGravando(false);
    }
  };

  /** A relação declarada ou o sinal do Atlas abrem na ficha; sem um deles, abre o projeto para relacionar. */
  const avalia = (l: Ligado) => {
    const e = dia.edges.find(
      (x) => (x.source === l.a && x.target === l.b) || (x.source === l.b && x.target === l.a),
    );
    if (e && onEdge) onEdge(e.id);
    else onEntity(sel?.id ?? l.a);
  };

  // --- lista: o que pede atenção, com o nome de cada conversa e tarefa
  const tem = (v: Vila, ...e: EstadoAgente[]) => de(v).some((a) => e.includes(a.e));
  const visiveis = mapa.vilas.filter(passa);
  const quando = (t: number) =>
    passado ? shortDay(dayString(new Date(t * 1000))).replace(/ \d{4}$/, '') : haCurto(t);
  const hoje = new Date();

  const nomeProjeto = (v: Vila, extra?: React.ReactNode, contexto = false) => (
    <div className="flex items-center gap-2 min-w-0">
      <button
        type="button"
        aria-current={sel?.id === v.id || undefined}
        onClick={() => onEntity(v.id)}
        className={cx(
          'min-w-0 truncate text-left cursor-pointer hover:text-moss-text',
          contexto ? 'text-[12px] text-ink-quiet' : 'text-[13px] font-medium text-ink',
        )}
      >
        {v.nome}
      </button>
      {extra}
    </div>
  );
  /** Uma conversa ou tarefa: abre no lugar dela do Bordo; sem isso, seleciona o projeto. */
  const item = (
    k: string,
    v: Vila,
    marca: React.ReactNode,
    texto: string,
    lado: string,
    abre?: () => void,
    alerta?: boolean,
  ) => (
    <button
      key={k}
      type="button"
      title={texto}
      onClick={abre ?? (() => onEntity(v.id))}
      className="w-full flex items-baseline gap-2 py-1 text-left text-[13px] text-ink cursor-pointer group/item"
    >
      <span className="w-3.5 shrink-0 flex justify-center self-center">{marca}</span>
      <span className="min-w-0 flex-1 truncate group-hover/item:underline underline-offset-2">{texto}</span>
      <span
        className={cx(
          'shrink-0 text-[11.5px] tabular-nums',
          alerta ? 'text-danger font-medium' : 'text-ink-quiet',
        )}
      >
        {lado}
      </span>
    </button>
  );
  const bloco = (v: Vila, dentro: React.ReactNode, extra?: React.ReactNode) => (
    <div
      key={v.id}
      data-projeto={v.id}
      draggable={podeMudar}
      onDragStart={(e) => {
        e.dataTransfer.setData(ARRASTA, v.id);
        e.dataTransfer.effectAllowed = 'move';
        setAba('territorios');
      }}
      onMouseEnter={() => motor?.aponta(v.id)}
      onMouseLeave={() => motor?.aponta(null)}
      className={cx(
        'break-inside-avoid rounded-[6px] px-2 py-1.5 mb-1',
        sel?.id === v.id ? 'bg-moss-wash/60' : 'hover:bg-paper-hover',
      )}
    >
      {nomeProjeto(v, extra, !!dentro)}
      {dentro}
    </div>
  );
  const conversa = (v: Vila, a: Agente) => {
    const s = a.s ? conversas.get(a.s) : undefined;
    const nome = `${NOMES[a.h] ?? a.h} ${FAZ[a.e]}`;
    return item(
      a.h,
      v,
      <Pontos agentes={[a]} />,
      // sem título próprio, a conversa vem com o código dela: diz menos que o estado do agente
      s?.title && !/ · [0-9a-f]{6,}$/i.test(s.title) ? s.title : nome,
      `${a.n > 1 ? `${a.n} conversas · ` : ''}${a.t ? haCurto(a.t) : ''}`,
      s && onOpenSession ? () => onOpenSession(s) : undefined,
    );
  };
  const porEstado = (...e: EstadoAgente[]) =>
    visiveis
      .filter((v) => tem(v, ...e))
      .map((v) => ({ v, l: de(v).filter((a) => e.includes(a.e)) }))
      .sort((a, b) => Math.max(...b.l.map((x) => x.t)) - Math.max(...a.l.map((x) => x.t)));
  const secao = (id: string, titulo: string, nota: string, l: React.ReactNode[], limite = 5) => {
    if (!l.length) return null;
    const tudo = verMais.has(id);
    return (
      <section key={id} className="mb-6">
        <h3 className="flex items-baseline gap-2 m-0 px-2 pb-1.5 text-[14px] font-semibold text-ink break-after-avoid">
          {titulo}
          <span
            className={cx('tabular-nums', id === 'espera' ? 'text-terracotta' : 'font-normal text-ink-quiet')}
          >
            {l.length}
          </span>
          {nota && <span className="font-normal text-[11.5px] text-ink-quiet truncate">{nota}</span>}
        </h3>
        {tudo ? l : l.slice(0, limite)}
        {l.length > limite && (
          <button
            type="button"
            onClick={() =>
              setVerMais((x) => {
                const n = new Set(x);
                if (!n.delete(id)) n.add(id);
                return n;
              })
            }
            className="px-2 py-1 text-[12px] text-moss-text hover:underline underline-offset-2 cursor-pointer"
          >
            {tudo ? 'Mostrar menos' : `Mais ${l.length - limite}`}
          </button>
        )}
      </section>
    );
  };
  const tarefa = (v: Vila, t: TaskItem) => {
    const prazo = prazoTxt(t.dueDate, hoje);
    return item(
      t.id,
      v,
      <i className="w-2.5 h-2.5 rounded-[2px] border-[1.5px] border-line-control" />,
      t.title,
      prazo || haCurto(Date.parse(t.createdAt) / 1000),
      onOpenTask ? () => onOpenTask(t.id) : undefined,
      prazo.startsWith('atrasada') || prazo === 'vence hoje',
    );
  };
  const marcaEvento = (e: Evento) =>
    e.tipo === 'sessao' ? (
      <i
        className="w-[7px] h-[7px] rounded-full"
        style={{ background: COR[e.sessao!.tool.toLowerCase()] ?? '#8b7b67' }}
      />
    ) : e.tipo === 'concluida' ? (
      <Check className="w-3.5 h-3.5 text-moss-text" />
    ) : (
      <Plus className="w-3.5 h-3.5 text-ink-quiet" />
    );

  const esperando = porEstado('espera');
  const paradas = visiveis
    .filter(parado)
    .sort((a, b) => (b.mexido ?? 999) - (a.mexido ?? 999) || b.abertas - a.abertas);
  const contagem: Partial<Record<Aba, number>> = {
    agora: visiveis.filter((v) => tem(v, 'executa', 'escreve', 'pensa', 'espera', 'parou')).length,
    parados: paradas.length,
  };
  // próxima tarefa de cada projeto: prazo primeiro, se for no próximo mês; depois os projetos mexidos há menos tempo
  const mes = new Date(hoje.getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
  const perto = (t: TaskItem) => (t.dueDate && t.dueDate.slice(0, 10) <= mes ? t.dueDate : '9999');
  const proximas = visiveis
    .filter((v) => pendentes.has(v.id))
    .map((v) => ({ v, t: pendentes.get(v.id)![0]! }))
    .sort(
      (a, b) =>
        perto(a.t).localeCompare(perto(b.t)) ||
        (a.v.mexido ?? 999) - (b.v.mexido ?? 999) ||
        b.v.abertas - a.v.abertas,
    );
  const secoes =
    aba === 'agora'
      ? [
          secao(
            'espera',
            'Esperando você',
            '',
            esperando.map(({ v, l }) =>
              bloco(
                v,
                l.map((a) => conversa(v, a)),
              ),
            ),
            5,
          ),
          secao(
            'trabalha',
            'Trabalhando',
            '',
            porEstado('executa', 'escreve', 'pensa').map(({ v, l }) =>
              bloco(
                v,
                l.map((a) => conversa(v, a)),
              ),
            ),
          ),
          secao(
            'parou',
            'Parou no meio',
            '',
            porEstado('parou').map(({ v, l }) =>
              bloco(
                v,
                l.map((a) => conversa(v, a)),
              ),
            ),
          ),
          secao(
            'proximas',
            'Próximas tarefas',
            'prazo primeiro',
            proximas.map(({ v, t }) =>
              bloco(
                v,
                tarefa(v, t),
                v.abertas > 1 && (
                  <span className="shrink-0 text-[11.5px] text-ink-quiet">+{v.abertas - 1}</span>
                ),
              ),
            ),
            8,
          ),
        ]
      : aba === 'mudou'
        ? [
            secao(
              'mudou',
              'Projetos mexidos',
              passado ? `nos ${janela} dias até aqui` : '',
              visiveis
                .filter((v) => eventos.has(v.id))
                .sort((a, b) => eventos.get(b.id)![0]!.t - eventos.get(a.id)![0]!.t)
                .map((v) => {
                  const l = eventos.get(v.id)!;
                  const tudo = verMais.has(v.id);
                  return bloco(
                    v,
                    <>
                      {(tudo ? l : l.slice(0, 3)).map((e) =>
                        item(
                          e.tipo + e.id,
                          v,
                          marcaEvento(e),
                          e.titulo,
                          quando(e.t),
                          e.sessao && onOpenSession
                            ? () => onOpenSession(e.sessao!)
                            : e.tarefa && onOpenTask
                              ? () => onOpenTask(e.tarefa!.id)
                              : undefined,
                        ),
                      )}
                      {l.length > 3 && !tudo && (
                        <button
                          type="button"
                          onClick={() => setVerMais((x) => new Set(x).add(v.id))}
                          className="pl-[22px] text-[12px] text-moss-text hover:underline underline-offset-2 cursor-pointer"
                        >
                          Mais {l.length - 3}
                        </button>
                      )}
                    </>,
                    <span className="ml-auto">
                      <Pontos agentes={de(v)} />
                    </span>,
                  );
                }),
              12,
            ),
          ]
        : aba === 'parados'
          ? [
              secao(
                'parados',
                'Parados com tarefa aberta',
                `${PARADO_DIAS} dias ou mais`,
                paradas.map((v) =>
                  bloco(
                    v,
                    (pendentes.get(v.id) ?? []).slice(0, 2).map((t) => tarefa(v, t)),
                    <span className="ml-auto shrink-0 text-[11.5px] text-danger tabular-nums">
                      {v.mexido === null ? 'sem registro' : pl(v.mexido, 'dia', 'dias')}
                    </span>,
                  ),
                ),
                12,
              ),
            ]
          : [];
  const vazio =
    aba !== 'territorios' && aba !== 'ligacoes' && secoes.every((s) => !s)
      ? presentes
        ? ['Nada com esse filtro', 'Limpe a busca ou os filtros para ver os outros projetos.']
        : aba === 'mudou'
          ? ['Nada mudou', 'Nenhuma conversa ou tarefa nova nesse período.']
          : ['Tudo em dia', 'Nenhuma tarefa esperando.']
      : null;

  // --- territórios
  const ordenados = [...mapa.territorios].sort(
    (a, b) => Number(a.id === SEM_FICHA) - Number(b.id === SEM_FICHA) || b.abertas - a.abertas || b.n - a.n,
  );
  const destinos = ordenados
    .filter((g) => g.id !== SEM_FICHA)
    .sort((a, b) => plano(a.nome).localeCompare(plano(b.nome)));
  const usos = new Map<string, string[]>();
  for (const g of mapa.territorios) usos.set(g.tema, [...(usos.get(g.tema) ?? []), g.nome]);
  const temaBotao = (g: Territorio, comNome: boolean) => (
    <SeletorDeTema
      territorio={g}
      escolhido={temas?.[g.id] ?? null}
      usos={usos}
      desligado={!onTheme || passado || gravando}
      comNome={comNome}
      aoEscolher={(t) => void trocaTema(g, t)}
    />
  );
  const terra = (g: Territorio) => {
    const vs = visiveis
      .filter((v) => v.regiao === g.id)
      .sort((a, b) => b.abertas - a.abertas || b.tamanho - a.tamanho);
    const aberta = abertas.has(g.id);
    const alvo = podeMudar && g.id !== SEM_FICHA;
    return (
      <div
        key={g.id}
        onDragOver={(e) => {
          if (!alvo || !e.dataTransfer.types.includes(ARRASTA)) return;
          e.preventDefault();
          if (sobreTerra !== g.id) {
            setSobreTerra(g.id);
            motor?.foca(g.id);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          setSobreTerra(null);
          motor?.foca(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          motor?.foca(null);
          void muda(e.dataTransfer.getData(ARRASTA), g.id);
        }}
        className={cx(
          'break-inside-avoid rounded-[5px] mb-0.5',
          sobreTerra === g.id && 'bg-moss-wash ring-1 ring-moss',
        )}
      >
        <div className="flex items-center gap-2 px-2 rounded-[5px] hover:bg-paper-hover">
          {temaBotao(g, false)}
          <button
            type="button"
            aria-expanded={aberta}
            data-territorio={g.id}
            onClick={() => {
              setAbertas(aberta ? new Set() : new Set([g.id]));
              onFocus(aberta ? null : g.id);
            }}
            className="min-w-0 flex-1 flex items-center gap-2 py-1.5 text-left cursor-pointer"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-ink truncate">{g.nome}</span>
              <span className="block text-[11.5px] text-ink-quiet truncate">
                {pl(passado ? vs.length : g.n, 'projeto', 'projetos')}
                {g.abertas > 0 && ` · ${pl(g.abertas, 'aberta', 'abertas')}`} · {TEMAS[g.tema]}
              </span>
            </span>
            <ChevronDown
              className={cx('w-3.5 h-3.5 shrink-0 text-muted transition-transform', !aberta && '-rotate-90')}
            />
          </button>
        </div>
        {aberta && (
          <div className="pl-7 pb-1">
            {vs.map((v) => (
              <div
                key={v.id}
                draggable={podeMudar}
                onDragStart={(e) => {
                  e.dataTransfer.setData(ARRASTA, v.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onMouseEnter={() => motor?.aponta(v.id)}
                onMouseLeave={() => motor?.aponta(null)}
              >
                <EntityRow
                  active={sel?.id === v.id}
                  onClick={() => onEntity(v.id)}
                  className="mx-0 !py-1"
                  title={
                    <button
                      type="button"
                      aria-current={sel?.id === v.id || undefined}
                      className="max-w-full truncate text-left cursor-pointer text-[13px]"
                    >
                      {v.nome}
                    </button>
                  }
                  meta={`${PORTES[v.porte]}${v.abertas ? ` · ${pl(v.abertas, 'aberta', 'abertas')}` : ''}${passado ? '' : ` · ${mexidoTxt(v)}`}`}
                  right={<Pontos agentes={de(v)} />}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const ABAS: Array<[Aba, string]> = [
    ['agora', 'Agora'],
    ['mudou', 'Mudou'],
    ['parados', 'Parados'],
    ['territorios', 'Territórios'],
    ['ligacoes', 'Ligações'],
  ];
  const movel = movendo ? vilas.get(movendo) : null;
  const emFoco = !sel && focus && !passado ? terras.get(focus) : undefined;
  const ferramenta =
    'grid place-items-center h-8 w-8 rounded-[6px] text-ink-soft hover:text-ink hover:bg-paper-hover cursor-pointer aria-pressed:bg-moss-wash aria-pressed:text-moss-text';

  const vivo = sel ? de(sel)[0] : undefined;
  const tarefaDoSel = sel && !passado ? pendentes.get(sel.id)?.[0] : undefined;
  const passoDoSel = sel && !passado ? projects.find((p) => p.id === sel.id)?.nextStep : undefined;
  const cartao = sel && !gaveta && !coberto && !movel && (
    <Cartao
      id={sel.id}
      nome={sel.nome}
      largo={aoLado}
      lugar={`${PORTES[sel.porte]} em ${terras.get(sel.regiao)?.nome}${
        sel.origem === 'nome'
          ? ' · deduzido pelo nome'
          : sel.origem === 'escolha'
            ? ' · escolhido por você'
            : ''
      }`}
      estado={
        passado
          ? { texto: `${pl(sel.abertas, 'tarefa aberta', 'tarefas abertas')} neste dia` }
          : vivo
            ? { marca: <Pontos agentes={[vivo]} />, texto: agentesTxt([vivo]) }
            : { texto: primeira(mexidoTxt(sel)), alerta: parado(sel) }
      }
      passo={
        passoDoSel
          ? { rotulo: 'Próximo passo', texto: passoDoSel }
          : tarefaDoSel && {
              rotulo: 'Próxima tarefa',
              texto: tarefaDoSel.title,
              lado: [
                prazoTxt(tarefaDoSel.dueDate, new Date()),
                sel.abertas > 1 && `mais ${pl(sel.abertas - 1, 'aberta', 'abertas')}`,
              ]
                .filter(Boolean)
                .join(' · '),
            }
      }
      aoPasso={!passoDoSel && tarefaDoSel && onOpenTask ? () => onOpenTask(tarefaDoSel.id) : undefined}
      aoEntrar={!passado && dentro && projects.some((p) => p.id === sel.id) ? () => entra(sel.id) : undefined}
      aoFechar={() => onEntity(null)}
      acoes={projects.some((p) => p.id === sel.id) ? acoes : undefined}
      mudar={
        !passado && podeMudar && !impacto ? (
          <BordoPopover.Root>
            <BordoPopover.Trigger asChild>
              <Button size="sm" variant="ghost" disabled={gravando} className="w-full justify-center">
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Mudar de território
              </Button>
            </BordoPopover.Trigger>
            <BordoPopover.Portal>
              <BordoPopover.Content
                side="top"
                align="end"
                sideOffset={8}
                className="z-50 w-[280px] rounded-[8px] border border-line bg-card p-2"
              >
                <div className="max-h-[300px] overflow-auto">
                  {destinos.map((g) => (
                    <BordoPopover.Close asChild key={g.id}>
                      <button
                        type="button"
                        disabled={g.id === sel.regiao}
                        onClick={() => void muda(sel.id, g.id)}
                        onMouseEnter={() => motor?.foca(g.id)}
                        onMouseLeave={() => motor?.foca(null)}
                        className="w-full flex items-center gap-2 rounded-[5px] px-2 py-1.5 text-left text-[13px] text-ink hover:bg-paper-hover cursor-pointer disabled:cursor-default disabled:text-muted"
                      >
                        <Amostra tema={g.tema} />
                        <span className="flex-1 truncate">{g.nome}</span>
                        <span className="text-[12px] text-ink-quiet tabular-nums">
                          {g.id === sel.regiao ? 'atual' : g.n}
                        </span>
                      </button>
                    </BordoPopover.Close>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1.5 border-t border-line-soft pt-2 mt-2">
                  <BordoPopover.Close asChild>
                    <Button size="sm" onClick={() => setMovendo(sel.id)}>
                      <MapPin className="w-3.5 h-3.5" />
                      Escolher no mapa
                    </Button>
                  </BordoPopover.Close>
                  {sel.origem === 'escolha' && (
                    <BordoPopover.Close asChild>
                      <Button size="sm" variant="ghost" onClick={() => void automatico(sel)}>
                        Voltar ao automático
                      </Button>
                    </BordoPopover.Close>
                  )}
                </div>
              </BordoPopover.Content>
            </BordoPopover.Portal>
          </BordoPopover.Root>
        ) : undefined
      }
    />
  );

  return (
    <div
      ref={raiz}
      className="absolute inset-0 overflow-hidden bg-paper-sunk"
      data-vilas={montado ? 'pronto' : 'montando'}
      data-forma={aoLado ? 'lado' : 'baixo'}
    >
      <div inert={!!visita3d || undefined} className="absolute inset-0 overflow-hidden">
        <div ref={palco} className="absolute inset-0" />
        <div ref={rotulos} className="absolute inset-0 pointer-events-none" />
        {!montado && (
          <p
            role="status"
            className="absolute inset-0 grid place-items-center m-0 text-[13px] text-ink-quiet"
          >
            {falha ?? 'Montando o mapa…'}
          </p>
        )}

        <div
          data-vilas-painel
          role="toolbar"
          aria-label="Mapa"
          aria-orientation="vertical"
          className={cx(
            FLUTUA,
            'absolute right-3 flex-col p-1',
            // em tela estreita a gaveta de baixo passaria por cima dele
            !aoLado && (aberto || coberto || cartao) ? 'hidden' : 'flex',
            gaveta === 'tempo' ? (passado ? 'bottom-[118px]' : 'bottom-[92px]') : 'bottom-3',
          )}
        >
          <button
            type="button"
            aria-label="Ver tudo"
            title="Ver tudo"
            onClick={() => {
              onFocus(null);
              aoLimpar?.();
              motor?.tudo();
            }}
            className={ferramenta}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="De cima"
            title="De cima"
            aria-pressed={planta}
            onClick={() => {
              motor?.planta(!planta);
              setPlanta(!planta);
            }}
            className={ferramenta}
          >
            <MapaPlano className="w-3.5 h-3.5" />
          </button>
          <BordoPopover.Root>
            <BordoPopover.Trigger asChild>
              <button
                type="button"
                aria-label="Relevo"
                title={`Relevo: ${RELEVOS[relevo].nome}`}
                className={ferramenta}
              >
                <Mountain className="w-3.5 h-3.5" />
              </button>
            </BordoPopover.Trigger>
            <BordoPopover.Portal>
              <BordoPopover.Content
                side="left"
                align="end"
                sideOffset={6}
                className="z-50 w-[270px] rounded-[8px] border border-line bg-card p-1.5"
              >
                <p className="m-0 px-2 py-1 text-[12px] text-ink-quiet">O que a altura mede</p>
                {(Object.keys(RELEVOS) as Relevo[]).map((r) => (
                  <BordoPopover.Close asChild key={r}>
                    <button
                      type="button"
                      data-relevo={r}
                      aria-pressed={relevo === r}
                      onClick={() => setRelevo(r)}
                      className="block w-full rounded-[5px] px-2 py-1.5 text-left cursor-pointer hover:bg-paper-hover aria-pressed:bg-moss-wash"
                    >
                      <span className="block text-[13px] text-ink">{RELEVOS[r].nome}</span>
                      <span className="block text-[11.5px] text-ink-quiet">{RELEVOS[r].mede}</span>
                    </button>
                  </BordoPopover.Close>
                ))}
                <p className="m-0 mt-1 border-t border-line-soft px-2 pt-2 pb-1 text-[12px] text-ink-quiet">
                  Mais altos por {RELEVOS[relevo].nome.toLowerCase()}
                </p>
                {[...visiveis]
                  .filter((v) => v.medida > 0)
                  .sort((a, b) => b.medida - a.medida || b.tamanho - a.tamanho)
                  .slice(0, 6)
                  .map((v) => (
                    <BordoPopover.Close asChild key={v.id}>
                      <button
                        type="button"
                        data-topo={v.id}
                        onClick={() => onEntity(v.id)}
                        className="flex w-full items-baseline gap-2 rounded-[5px] px-2 py-1 text-left text-[12.5px] text-ink cursor-pointer hover:bg-paper-hover"
                      >
                        <span className="min-w-0 flex-1 truncate">{v.nome}</span>
                        <span className="shrink-0 text-[11.5px] tabular-nums text-ink-quiet">
                          {relevo === 'recencia' ? (v.mexido ? `${v.mexido} d` : 'hoje') : v.medida}
                        </span>
                      </button>
                    </BordoPopover.Close>
                  ))}
              </BordoPopover.Content>
            </BordoPopover.Portal>
          </BordoPopover.Root>
          <BordoPopover.Root>
            <BordoPopover.Trigger asChild>
              <button type="button" aria-label="Legenda" title="Legenda" className={ferramenta}>
                <Info className="w-3.5 h-3.5" />
              </button>
            </BordoPopover.Trigger>
            <BordoPopover.Portal>
              <BordoPopover.Content
                side="left"
                align="end"
                sideOffset={6}
                className="z-50 w-[300px] rounded-[8px] border border-line bg-card p-4"
              >
                <Legenda relevo={relevo} />
              </BordoPopover.Content>
            </BordoPopover.Portal>
          </BordoPopover.Root>
        </div>

        {!aberto && !coberto && (
          <button
            type="button"
            data-vilas-painel
            data-abre="lista"
            onClick={() => aoGaveta('lista')}
            className={cx(
              FLUTUA,
              'absolute left-3 top-[60px] inline-flex h-9 items-center gap-2 px-3 text-[13px] font-medium text-ink cursor-pointer hover:bg-paper-hover',
            )}
          >
            <PanelLeft className="w-3.5 h-3.5 text-ink-quiet" />
            {passado ? 'Acompanhar' : 'Agora'}
            {!passado && !!contagem.agora && (
              <span className="tabular-nums text-terracotta">{contagem.agora}</span>
            )}
          </button>
        )}
        {cartao}

        <div
          className={cx(
            'absolute flex flex-col items-center gap-1.5 pointer-events-none',
            aoLado ? 'left-[150px] right-[64px]' : 'inset-x-3',
            gaveta === 'tempo'
              ? passado
                ? 'bottom-[118px]'
                : 'bottom-[92px]'
              : aoLado
                ? 'bottom-3'
                : 'bottom-[60px]',
          )}
        >
          {aviso && (
            <div
              data-vilas-painel
              role={aviso.erro ? 'alert' : 'status'}
              className={cx(
                'pointer-events-auto flex items-center gap-3 rounded-[6px] border bg-card px-3 py-1.5 text-[13px]',
                aviso.erro ? 'border-danger/40 text-danger' : 'border-line text-ink',
              )}
            >
              {aviso.texto}
              {(aviso.mudanca || aviso.tema) && (
                <Button
                  size="sm"
                  disabled={gravando}
                  onClick={() => void (aviso.mudanca ? desfaz(aviso.mudanca) : desfazTema(aviso.tema!))}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Desfazer
                </Button>
              )}
            </div>
          )}
          {pedido && !aberta && (
            <div
              data-vilas-painel
              data-pedido={impacto ? 'impacto' : 'grupo'}
              role="status"
              className="pointer-events-auto flex items-center gap-3 rounded-[6px] border border-line bg-card px-3 py-1.5 text-[13px] text-ink max-w-full"
            >
              <span className="min-w-0">
                {impacto
                  ? resumoDoImpacto(impacto, vilas.get(impacto.centro)?.nome ?? '')
                  : `${pl(pedido.length, 'projeto', 'projetos')} em foco`}
              </span>
              {aoLimpar && (
                <Button size="sm" variant="ghost" onClick={aoLimpar}>
                  Limpar
                </Button>
              )}
            </div>
          )}
          {movel ? (
            <div
              data-vilas-painel
              role="status"
              className="pointer-events-auto flex items-center gap-3 rounded-[6px] border border-moss bg-card px-3 py-1.5 text-[13px] text-ink"
            >
              <MapPin className="w-4 h-4 text-moss" />
              <span>
                {mira && mira !== SEM_FICHA
                  ? `Levar ${movel.nome} para ${terras.get(mira)?.nome}`
                  : `Clique no território que vai receber ${movel.nome}`}
              </span>
              <Button size="sm" variant="ghost" onClick={() => setMovendo(null)}>
                Cancelar
              </Button>
            </div>
          ) : emFoco ? (
            <div
              data-vilas-painel
              className="pointer-events-auto flex items-center gap-3 rounded-[6px] border border-line bg-card px-3 py-1.5 max-w-full"
            >
              <span className="min-w-0 truncate text-[13px] font-medium text-ink">{emFoco.nome}</span>
              <span className="shrink-0 text-[12px] text-ink-quiet">
                {pl(emFoco.n, 'projeto', 'projetos')}
              </span>
              {temaBotao(emFoco, true)}
            </div>
          ) : null}
        </div>
      </div>

      {aberto && (
        <aside
          inert={!!visita3d || undefined}
          data-vilas-painel
          aria-label="Acompanhamento"
          className={cx(
            'absolute z-10 flex flex-col min-h-0 overflow-hidden',
            FLUTUA,
            aoLado ? 'left-3 top-[60px] bottom-[60px] w-[360px]' : 'inset-x-3 bottom-[60px] h-[46%]',
          )}
        >
          <header className="flex items-start gap-2 px-4 pt-3.5">
            <div className="min-w-0 flex-1">
              <h2 className="m-0 font-editorial text-[20px] leading-tight text-ink">Acompanhar</h2>
              <p role="status" className="m-0 mt-0.5 text-[12px] text-ink-quiet">
                {passado
                  ? `${pl(visiveis.length, 'projeto existia', 'projetos existiam')} em ${shortDay(dayString(new Date(corte * 1000)))} · ${pl(
                      visiveis.reduce((n, v) => n + v.abertas, 0),
                      'aberta',
                      'abertas',
                    )}`
                  : `${presentes ? `${visiveis.length} de ${mapa.vilas.length} projetos` : pl(mapa.vilas.length, 'projeto', 'projetos')} · ${pl(
                      visiveis.reduce((n, v) => n + v.abertas, 0),
                      'tarefa aberta',
                      'tarefas abertas',
                    )}${sinais ? '' : ' · sem agentes ao vivo'}`}
              </p>
            </div>
            <button
              type="button"
              aria-label="Fechar a lista"
              onClick={() => aoGaveta(null)}
              className="-mr-1 rounded-[4px] p-1 text-ink-quiet hover:bg-paper-hover hover:text-ink cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </header>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 px-4 border-b border-line">
            <div role="tablist" aria-label="Acompanhar" className="flex gap-3 self-stretch">
              {ABAS.filter(([id]) => !passado || (id !== 'agora' && id !== 'parados')).map(([id, nome]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={aba === id}
                  onClick={() => setAba(id)}
                  className={cx(
                    'py-2 -mb-px text-[12.5px] border-b-2 cursor-pointer whitespace-nowrap',
                    aba === id
                      ? 'border-moss text-ink font-medium'
                      : 'border-transparent text-ink-quiet hover:text-ink',
                  )}
                >
                  {nome}
                  {!!contagem[id] && <span className="ml-1 tabular-nums text-muted">{contagem[id]}</span>}
                </button>
              ))}
            </div>
            {aba === 'mudou' && !passado && (
              <div role="group" aria-label="Período" className="flex gap-0.5 text-[12px]">
                {(['24 h', '7 dias', ...(visita ? ['Última visita'] : [])] as Prazo[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={prazo === p}
                    onClick={() => setPrazo(p)}
                    className="px-1.5 py-0.5 rounded-[4px] text-ink-quiet hover:text-ink cursor-pointer aria-pressed:bg-paper-sunk aria-pressed:text-ink"
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div
            className={cx(
              'flex-1 min-h-0 overflow-auto overscroll-contain px-2 pt-4 pb-3',
              !aoLado && tamanho.w >= 600 && '[&>div]:columns-2 [&>div]:gap-5',
              !aoLado && tamanho.w >= 1100 && '[&>div]:columns-3',
            )}
          >
            {vazio ? (
              <EmptyState title={vazio[0]!} description={vazio[1]!} />
            ) : (
              <div>
                {aba === 'territorios' ? (
                  ordenados.map(terra)
                ) : aba === 'ligacoes' ? (
                  <Ligacoes
                    ligados={ligados}
                    contagem={contagemTipos}
                    tipos={tipos}
                    aoTrocarTipos={setTipos}
                    temas={temasEmComum}
                    tema={temaAceso?.id ?? null}
                    aoTema={(t) => {
                      setTema(t);
                      setLigacao(null);
                      if (t) motor?.tudo();
                    }}
                    aberta={aberta?.id ?? null}
                    aoAbrir={setLigacao}
                    aoApontar={setApontada}
                    projeto={sel}
                    aoProjeto={onEntity}
                    nome={(id) => vilas.get(id)?.nome ?? id}
                    mudancas={sel ? mudancasDe(graphiti.dados, sel.id, corte) : []}
                    conversa={(uid) => conversas.get(uid)}
                    aoConversa={onOpenSession}
                    aoAvaliar={avalia}
                    aoGrafo={onGraph}
                    estado={graphiti.estado}
                    aoTentar={() => void buscaGraphiti()}
                  />
                ) : (
                  secoes
                )}
              </div>
            )}
          </div>
        </aside>
      )}
      {visita3d && dentro && visitado && (
        <Interior
          key={visitado.id}
          dentro={dentro}
          vila={visita3d}
          projeto={visitado}
          territorio={terras.get(visita3d.regiao)?.nome ?? ''}
          habitat={terras.get(visita3d.regiao)?.tema ?? 'charneca'}
          agentes={agentes ? de(visita3d) : null}
          descreve={(a) => agentesTxt([a])}
          sessions={catalog}
          tasks={tasks}
          memoryFacts={memoryFacts}
          deliverables={deliverables ?? []}
          environment={environment}
          porte={PORTES[visita3d.porte] ?? 'Vila'}
          aoSair={() => {
            setVisitando(null);
          }}
        />
      )}
    </div>
  );
}
