/** A vila por dentro: a cena 3D com os quadros do projeto e, ao lado, o painel do Bordo da área escolhida. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Folder,
  Images,
  LayoutDashboard,
  Mail,
  Server,
  SquarePen,
  Trees,
  X,
} from 'lucide-react';
import type {
  DeliverableItem,
  EnvironmentSnapshot,
  MemoryFact,
  Project,
  SessionRecord,
  TaskItem,
} from '@bordo/domain';
import { Button, cx } from '@bordo/ui';
import type { Agente, Vila } from './dados';
import {
  AREAS,
  SEM_DATA,
  assinatura,
  capasDe,
  retrato,
  type Alvo,
  type Area,
  type ItemDePasta,
} from './interior/retrato';
import { criaCena, type Cena, type Morador } from './interior/cena.js';
import { encaixa, type Folha } from './interior/folha';
import { FLUTUA } from './estilo';
import './vilas.css';

export type { Area, ItemDePasta } from './interior/retrato';

/** O que o Bordo empresta para a vila por dentro. */
export interface Dentro {
  /** O painel do Bordo de uma área do projeto. */
  painel: (projeto: Project, area: Area) => React.ReactNode;
  /** Interface que fica no próprio quadro, no lugar do desenho; `null` mantém o desenho. */
  quadro?: (
    projeto: Project,
    area: Area,
    vila: { espera: Espera[]; dias: number[]; abreSessao: (uid: string) => void },
  ) => React.ReactNode | null;
  /** Itens da pasta principal; `null` se o projeto não tem pasta neste Mac. */
  pasta?: (projeto: Project) => Promise<ItemDePasta[] | null>;
  /** Miniatura de uma entrega, como endereço de imagem. */
  capa?: (caminho: string) => Promise<string | null>;
  sessao?: (uid: string) => void;
  tarefa?: (id: string) => void;
  arquivo?: (caminho: string) => void;
  projeto?: (id: string) => void;
}
/** Conversa em que um agente parou para esperar resposta. */
export interface Espera {
  uid: string;
  titulo: string;
  /** Agente e estado, por extenso. */
  quem: string;
}
export interface InteriorProps {
  dentro: Dentro;
  vila: Vila;
  projeto: Project;
  territorio: string;
  habitat: string;
  /** Agentes neste projeto agora; `null` se não há sinal ao vivo. */
  agentes: Agente[] | null;
  /** Nome e estado de cada agente, por extenso. */
  descreve: (a: Agente) => string;
  sessions: SessionRecord[];
  tasks: TaskItem[];
  memoryFacts: MemoryFact[];
  deliverables: DeliverableItem[];
  environment?: EnvironmentSnapshot;
  porte: string;
  aoSair: () => void;
}

const FAZ: Record<Agente['e'], Morador['faz']> = {
  executa: 'work',
  escreve: 'work',
  pensa: 'work',
  espera: 'rest',
  parou: 'rest',
  descansa: 'idle',
};
const BONECOS = ['claude', 'codex', 'hermes', 'antigravity', 'pi'];
const ICONE: Record<Area, typeof Mail> = {
  projeto: LayoutDashboard,
  sessoes: Mail,
  entregas: Images,
  arquivos: Folder,
  ambiente: Server,
  memoria: Trees,
};
const noturno = (): boolean => {
  const el = document.documentElement;
  return el.getAttribute('data-theme') === 'dark' || el.classList.contains('dark');
};

export function Interior({
  dentro,
  vila,
  projeto,
  territorio,
  habitat,
  agentes,
  descreve,
  sessions,
  tasks,
  memoryFacts,
  deliverables,
  environment,
  porte,
  aoSair,
}: InteriorProps) {
  const raiz = useRef<HTMLDivElement>(null);
  const palco = useRef<HTMLDivElement>(null);
  const rotulos = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState<Area | null>(null);
  const [cena, setCena] = useState<Cena | null>(null);
  const [falha, setFalha] = useState(false);
  /** O painel completo do Bordo, por cima da cena; o quadro sozinho basta para olhar. */
  const [painel, setPainel] = useState(false);
  const [fala, setFala] = useState('');

  // --- o que não vem no índice: a pasta do projeto e as miniaturas
  const empresta = useRef(dentro);
  empresta.current = dentro;
  const [pasta, setPasta] = useState<{ itens: ItemDePasta[] | null; aviso: string }>({
    itens: null,
    aviso: 'Lendo a pasta…',
  });
  const raizLocal = (projeto as { roots?: string[] }).roots?.[0] ?? projeto.root;
  useEffect(() => {
    let vivo = true;
    void (async () => {
      try {
        const itens = (await empresta.current.pasta?.(projeto)) ?? null;
        if (vivo) setPasta({ itens, aviso: itens ? 'Nenhum arquivo nesta pasta' : 'Sem pasta neste Mac' });
      } catch {
        if (vivo) setPasta({ itens: null, aviso: 'Pasta indisponível agora' });
      }
    })();
    return () => {
      vivo = false;
    };
  }, [projeto.id, raizLocal]);
  const [capas, setCapas] = useState<Record<string, string>>({});
  const caminhos = capasDe(projeto.id, deliverables);
  useEffect(() => {
    let vivo = true;
    void (async () => {
      const achadas: Record<string, string> = {};
      const fila = [...caminhos];
      // duas de cada vez, como a galeria do Bordo
      const puxa = async () => {
        for (let p = fila.shift(); p && vivo; p = fila.shift()) {
          const src = await empresta.current.capa?.(p).catch(() => null);
          if (src?.startsWith('data:image/')) achadas[p] = src;
        }
      };
      await Promise.all([puxa(), puxa()]);
      if (vivo) setCapas(achadas);
    })();
    return () => {
      vivo = false;
    };
  }, [caminhos.join('\n')]);

  const dados = useMemo(
    () =>
      retrato({
        projeto,
        porte: vila.porte,
        territorio,
        sessions,
        tasks,
        memoryFacts,
        deliverables,
        environment,
        pasta: pasta.itens,
        semArquivos: pasta.aviso,
        capas,
      }),
    [projeto, vila.porte, territorio, sessions, tasks, memoryFacts, deliverables, environment, pasta, capas],
  );
  const chave = assinatura(dados);

  // --- moradores: quem já trabalhou aqui ou está aqui agora
  const moradores: Morador[] = useMemo(() => {
    const n = new Map(Object.entries(dados.harness).map(([k, v]) => [k.toLowerCase(), v]));
    return BONECOS.filter((h) => n.has(h) || agentes?.some((a) => a.h === h)).map((h) => {
      const a = agentes?.find((x) => x.h === h);
      if (a) return { h, faz: FAZ[a.e], e: a.e, n: a.n, texto: descreve(a) };
      const i = dados.tools.findIndex((t) => t.toLowerCase() === h);
      const d = Math.floor(dados.ages[i] ?? 0);
      return {
        h,
        // sem agente ativo não há trabalho à mostra; quem passou aqui na última semana toma chá
        faz: d < 7 ? 'rest' : 'idle',
        n: 1,
        texto: `${dados.tools[i]} · última sessão ${d >= SEM_DATA ? 'sem data' : d < 1 ? 'nas últimas 24 h' : d === 1 ? 'há 1 dia' : `há ${d} dias`}`,
      };
    });
  }, [chave, agentes]);
  const elenco = moradores.map((m) => m.h).join();
  const vistos = JSON.stringify(moradores);

  // --- quadro vivo: componentes do Bordo encaixados no papel do quadro 3D
  const espera: Espera[] = (agentes ?? [])
    .filter((a) => a.e === 'espera' && a.s)
    .map((a) => ({
      uid: a.s!,
      titulo: sessions.find((s) => s.uid === a.s)?.title ?? 'Conversa sem título',
      quem: descreve(a),
    }));
  const doQuadro = (a: Area) =>
    dentro.quadro?.(projeto, a, {
      espera,
      dias: dados.days.slice(0, 14).reverse(),
      abreSessao: (uid) => abre.current({ tipo: 'sessao', id: uid }),
    }) ?? null;
  const vivas = AREAS.map((a) => a.id).filter((a) => dentro.quadro && doQuadro(a) !== null);
  const papel = useRef<HTMLDivElement>(null);
  const medida = useRef({ w: 0, h: 0 });
  const pousa = useRef<(f: Folha | null) => void>(() => {});
  pousa.current = (f) => {
    const el = papel.current;
    if (!el) return;
    const visivel = !!f && f.k > 0.55;
    el.style.visibility = visivel ? 'visible' : 'hidden';
    if (!f || !visivel) return;
    const [a, b, , d] = f.cantos;
    const m = medida.current;
    if (f.parada || !m.w) {
      m.w = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]));
      m.h = Math.round(Math.hypot(d[0] - a[0], d[1] - a[1]));
      el.style.width = `${m.w}px`;
      el.style.height = `${m.h}px`;
    }
    el.style.opacity = String(Math.min(1, (f.k - 0.55) / 0.35));
    el.style.transform = encaixa(m.w, m.h, f.cantos);
  };

  // --- a cena
  const [tamanho, setTamanho] = useState({ w: 1200, h: 800 });
  const largo = tamanho.w >= 900;
  const lado = !painel || falha ? 0 : largo ? Math.min(600, Math.round(tamanho.w * 0.44)) : 0;
  const baixo = painel && !largo && !falha ? Math.round(tamanho.h * 0.55) : 0;
  const cobre = useRef({ lado, baixo });
  cobre.current = { lado, baixo };
  useEffect(() => cena?.ajusta(), [cena, lado, baixo]);
  const vivos = useRef({ dados, moradores, area, chave });
  vivos.current = { dados, moradores, area, chave };
  const desenhada = useRef('');
  const abre = useRef<(a: Alvo) => void>(() => {});
  abre.current = (a) => {
    if (a.tipo === 'sessao') {
      setArea('sessoes');
      setPainel(true);
      dentro.sessao?.(a.id);
    } else if (a.tipo === 'tarefa') dentro.tarefa?.(a.id);
    else dentro.arquivo?.(a.id);
  };
  const agente = useRef<(h: string) => void>(() => {});
  agente.current = (h) => {
    const s =
      agentes?.find((a) => a.h === h)?.s ?? dados.sessions.find((x) => x.tool.toLowerCase() === h)?.uid;
    setArea('sessoes');
    setPainel(true);
    if (s) dentro.sessao?.(s);
  };
  useEffect(() => {
    let c: Cena | null = null;
    setFalha(false);
    // um respiro antes da parte pesada, para a tela mostrar que está abrindo
    const timer = window.setTimeout(() => {
      try {
        const v = vivos.current;
        c = criaCena({
          palco: palco.current!,
          rotulos: rotulos.current!,
          dados: v.dados,
          bonecos: elenco ? elenco.split(',') : [],
          habitat,
          noite: noturno(),
          livre: () => {
            const w = palco.current?.clientWidth ?? 1;
            const h = palco.current?.clientHeight ?? 1;
            const c = cobre.current;
            // conversa ou ficha de tarefa abertas ao lado também tiram espaço
            const x0 = palco.current?.getBoundingClientRect().left ?? 0;
            const borda = Math.min(
              w,
              ...[
                ...document.querySelectorAll('[data-bordo-assistant], aside[aria-label="Ficha da tarefa"]'),
              ].map((el) => el.getBoundingClientRect().left - x0),
            );
            const direita = Math.min(w - c.lado, borda >= 320 ? borda : w);
            return [12, 62, Math.max(240, direita - 12), Math.max(180, h - c.baixo - 66)];
          },
          vivas,
          ao: {
            folha: (f) => pousa.current(f),
            area: setArea,
            abre: (a) => abre.current(a),
            morador: (h) => agente.current(h),
            fala: setFala,
          },
        });
        desenhada.current = v.chave;
        c.moradores(v.moradores);
        if (v.area) c.foca(v.area, true);
        setCena(c);
      } catch (erro) {
        console.error('Vila por dentro: 3D indisponível', erro);
        setFalha(true);
        setArea((a) => a ?? 'projeto');
      }
    }, 40);
    return () => {
      window.clearTimeout(timer);
      c?.fim();
      setCena(null);
    };
  }, [projeto.id, vila.porte, habitat, elenco]);
  useEffect(() => {
    if (!cena || desenhada.current === chave) return;
    desenhada.current = chave;
    cena.atualiza(vivos.current.dados);
  }, [cena, chave]);
  useEffect(() => cena?.moradores(vivos.current.moradores), [cena, vistos]);
  useEffect(() => {
    medida.current = { w: 0, h: 0 };
    cena?.foca(area);
  }, [cena, area]);
  useEffect(() => {
    if (!cena) return;
    const obs = new MutationObserver(() => cena.noite(noturno()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => obs.disconnect();
  }, [cena]);
  useEffect(() => {
    const obs = new ResizeObserver(
      ([e]) => e && setTamanho({ w: e.contentRect.width, h: e.contentRect.height }),
    );
    obs.observe(raiz.current!);
    return () => obs.disconnect();
  }, []);

  // --- teclado: Esc volta um nível por vez; setas e Enter andam pelo quadro
  const tecla = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if ((e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]')) return;
    e.stopPropagation();
    e.preventDefault();
    if (painel && !falha) {
      setPainel(false);
      palco.current?.focus();
      return;
    }
    if (cena?.volta()) return;
    if (area) {
      setArea(null);
      palco.current?.focus();
    } else aoSair();
  };
  const noPalco = (e: React.KeyboardEvent) => {
    if (!area || e.target !== palco.current) return;
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      cena?.seta(/Down|Right/.test(e.key) ? 1 : -1);
    } else if (e.key === 'Enter') cena?.entra();
  };
  useEffect(() => palco.current?.focus({ preventScroll: true }), []);

  const T = dados.total;
  const conta: Record<Area, number> = {
    projeto: T.tasks,
    sessoes: T.sessions,
    entregas: T.deliver,
    arquivos: T.files,
    ambiente: dados.procs.length,
    memoria: T.memory,
  };
  const atual = AREAS.find((a) => a.id === area);

  const aberto = !!area && (painel || falha);
  const escolhe = (a: Area) => {
    if (area === a && !falha) {
      setArea(null);
      setPainel(false);
    } else setArea(a);
  };

  return (
    <section
      ref={raiz}
      aria-label={`Vila de ${projeto.name}`}
      data-vila-dentro={cena ? 'pronta' : falha ? 'falhou' : 'abrindo'}
      data-area={area ?? ''}
      onKeyDown={tecla}
      className="absolute inset-0 z-10 overflow-hidden bg-paper-sunk"
    >
      <div
        ref={palco}
        tabIndex={0}
        role="application"
        aria-label={
          atual
            ? `Quadro ${atual.nome}. Setas percorrem, Enter abre, Esc volta.`
            : 'Vila em 3D. Os botões embaixo levam a cada prédio.'
        }
        onKeyDown={noPalco}
        className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-moss"
      />
      <div ref={rotulos} className="vilas-mundo" />
      {cena && area && vivas.includes(area) && (
        <div
          ref={papel}
          data-quadro-vivo={area}
          className="vila-folha absolute left-0 top-0 origin-top-left overflow-hidden"
          style={{ visibility: 'hidden' }}
        >
          {doQuadro(area)}
        </div>
      )}
      {!cena && !falha && (
        <p role="status" className="absolute inset-0 m-0 grid place-items-center text-[13px] text-ink-quiet">
          Abrindo a vila…
        </p>
      )}
      <p className="sr-only" aria-live="polite">
        {fala}
      </p>

      {/* o que fica sobre a cena acompanha o pedaço à vista */}
      <div
        className="absolute inset-y-0 left-0 pointer-events-none [&>*]:pointer-events-auto"
        style={{ right: lado }}
      >
        <header
          className={cx(
            FLUTUA,
            'absolute left-3 top-3 flex h-10 max-w-[calc(100%-24px)] items-center gap-2 pl-1 pr-3.5',
          )}
        >
          <Button size="sm" variant="ghost" onClick={aoSair}>
            <ArrowLeft className="w-3.5 h-3.5" />
            Mapa
          </Button>
          <h2 className="m-0 min-w-0 truncate font-editorial text-[18px] leading-none text-ink">
            {projeto.name}
          </h2>
          {largo && !painel && (
            <span className="truncate text-[12px] text-ink-quiet">
              {porte} em {territorio}
            </span>
          )}
        </header>
        {!aberto && (
          <div
            className={cx(
              FLUTUA,
              'absolute right-3 flex h-10 items-center gap-1 px-1',
              largo ? 'top-3' : 'top-[60px]',
            )}
          >
            {area && (
              <Button size="sm" variant="primary" data-abre="painel" onClick={() => setPainel(true)}>
                <SquarePen className="w-3.5 h-3.5" />
                Abrir painel
              </Button>
            )}
            {dentro.projeto && (
              <Button size="sm" variant="ghost" onClick={() => dentro.projeto!(projeto.id)}>
                Abrir projeto
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>
        )}
        <nav
          aria-label="Prédios da vila"
          className={cx(FLUTUA, 'absolute left-1/2 flex -translate-x-1/2 gap-0.5 p-1')}
          style={{ bottom: baixo + 12 }}
        >
          {AREAS.map((a) => {
            const Icone = ICONE[a.id];
            const nomes = tamanho.w - lado >= 860;
            return (
              <button
                key={a.id}
                type="button"
                data-predio={a.id}
                aria-pressed={area === a.id}
                aria-label={a.nome}
                title={`${a.nome} · ${a.predio}`}
                onClick={() => escolhe(a.id)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-2.5 text-[13px] text-ink-soft hover:bg-paper-hover hover:text-ink cursor-pointer aria-pressed:bg-moss aria-pressed:text-white"
              >
                <Icone className="w-4 h-4 shrink-0" />
                {(nomes || area === a.id) && a.nome}
                {conta[a.id] > 0 && (
                  <span className="text-[12px] tabular-nums opacity-70">{conta[a.id]}</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {aberto && (
        <aside
          data-vila-painel
          aria-label={atual?.nome ?? 'Painel'}
          style={falha ? undefined : largo ? { width: lado - 12 } : { height: baixo - 12 }}
          className={cx(
            FLUTUA,
            'absolute z-10 flex min-h-0 flex-col overflow-hidden',
            falha
              ? 'inset-x-3 top-[60px] bottom-[66px]'
              : largo
                ? 'right-3 top-3 bottom-3'
                : 'inset-x-3 bottom-3',
          )}
        >
          <div className="flex items-center gap-2 px-4 pt-3 pb-2">
            <h3 className="m-0 flex-1 font-editorial text-[20px] leading-tight text-ink">{atual?.nome}</h3>
            {falha ? (
              <span className="text-[12px] text-ink-quiet">3D indisponível neste Mac</span>
            ) : (
              <button
                type="button"
                aria-label="Fechar painel"
                title="Voltar ao quadro"
                onClick={() => setPainel(false)}
                className="-mr-1 rounded-[4px] p-1 text-ink-quiet hover:bg-paper-hover hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div
            className="min-h-0 flex-1 overflow-auto overscroll-contain px-4 pb-4 pt-1"
            key={projeto.id + area}
          >
            {area && dentro.painel(projeto, area)}
          </div>
        </aside>
      )}
    </section>
  );
}
