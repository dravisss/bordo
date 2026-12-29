import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, X } from 'lucide-react';
import type { SessionRecord } from '@bordo/domain';
import { Button, EmptyState, cx } from '@bordo/ui';
import { verbs } from '../AtlasEditor';
import type { Change } from '../universeModel';
import { ORDEM_TIPOS, TIPOS, type Ligado, type Prova, type TemaComum, type TipoLigacao } from './ligacoes';

const data = (iso: string): string =>
  new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
/** Trechos de conversa vêm com marcação de texto; aqui só interessa a frase. */
const semMarcas = (s: string): string =>
  s
    .replace(/[*`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export interface LigacoesProps {
  /** Já com os tipos escolhidos e só entre projetos visíveis. */
  ligados: Ligado[];
  contagem: Partial<Record<TipoLigacao, number>>;
  tipos: ReadonlySet<TipoLigacao>;
  aoTrocarTipos: (t: Set<TipoLigacao>) => void;
  temas: TemaComum[];
  tema: string | null;
  aoTema: (id: string | null) => void;
  aberta: string | null;
  aoAbrir: (id: string | null) => void;
  aoApontar: (id: string | null) => void;
  projeto: { id: string; nome: string } | null;
  aoProjeto: (id: string | null) => void;
  nome: (id: string) => string;
  mudancas: Change[];
  /** A conversa, se o Bordo consegue abri-la. */
  conversa: (uid: string) => SessionRecord | undefined;
  aoConversa?: (s: SessionRecord) => void;
  /** Avaliar o sinal ou editar a relação na ficha. */
  aoAvaliar: (l: Ligado) => void;
  aoGrafo?: (projeto: string | null) => void;
  estado: 'carregando' | 'pronto' | 'falhou' | 'sem';
  aoTentar: () => void;
}

function Traco({ tipo }: { tipo: TipoLigacao }) {
  const cor = TIPOS[tipo].cor;
  return (
    <svg viewBox="0 0 16 6" className="w-4 h-1.5 shrink-0" aria-hidden="true">
      <path
        d="M1 3H15"
        stroke={cor}
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray={tipo === 'tag' || tipo === 'consulta' ? '3 4' : undefined}
      />
    </svg>
  );
}

export function Ligacoes(p: LigacoesProps) {
  const [quantas, setQuantas] = useState(8);
  const detalhe = useRef<HTMLDivElement>(null);
  // aberta pela lista ou por um clique no mapa, a prova fica à vista
  useEffect(() => {
    if (p.aberta) detalhe.current?.scrollIntoView({ block: 'nearest' });
  }, [p.aberta]);
  const outro = (l: Ligado) => (p.projeto?.id === l.a ? l.b : l.a);
  // o sentido importa: quem bloqueia, usa ou surgiu de quem
  const rotulo = (x: Prova) =>
    verbs[x.label] ? `${p.nome(x.from)} ${verbs[x.label]} ${p.nome(x.to)}` : maiuscula(x.label);
  const botaoConversa = (s: SessionRecord | undefined, chave: string) => {
    if (!s) return null;
    const abre = p.conversa(s.uid);
    return (
      <button
        key={chave}
        type="button"
        disabled={!abre || !p.aoConversa}
        title={abre ? s.title : 'Conversa recuperada: abra pelo Grafo'}
        onClick={() => abre && p.aoConversa?.(abre)}
        className="block w-full truncate text-left text-[12px] text-moss-text enabled:cursor-pointer enabled:hover:underline underline-offset-2 disabled:text-ink-quiet"
      >
        {p.nome(s.projectId)}: {s.title || 'conversa sem título'}
      </button>
    );
  };
  const prova = (x: Prova, i: number) => (
    <li key={i} className="space-y-1">
      <p className="m-0 flex items-start gap-2 text-[12.5px] text-ink">
        <span className="pt-[7px]">
          <Traco tipo={x.kind} />
        </span>
        <span className="min-w-0">
          {rotulo(x)}
          <span className="block text-[11.5px] text-ink-quiet">
            {TIPOS[x.kind].nome}
            {x.kind === 'semantic' && (x.reviewed ? ' · revisada' : ' · sugestão ainda não revisada')}
          </span>
        </span>
      </p>
      {x.note && <p className="m-0 pl-6 text-[12px] text-ink-soft">{x.note}</p>}
      {x.evidence?.slice(0, 2).map((e, j) => (
        <blockquote
          key={j}
          className="m-0 ml-6 border-l-2 border-line pl-2 text-[12px] text-ink-quiet line-clamp-3"
          title={semMarcas(e.text)}
        >
          {semMarcas(e.text)}
        </blockquote>
      ))}
      <div className="pl-6">
        {(x.sessions ?? x.sources ?? []).map((s, j) => botaoConversa(s, `${i}.${j}`))}
      </div>
    </li>
  );
  const linha = (l: Ligado) => {
    const aberta = p.aberta === l.id;
    return (
      <div
        key={l.id}
        data-ligacao={l.id}
        ref={aberta ? detalhe : undefined}
        onMouseEnter={() => p.aoApontar(l.id)}
        onMouseLeave={() => p.aoApontar(null)}
        className={cx(
          'break-inside-avoid rounded-[5px] mb-0.5',
          aberta ? 'bg-moss-wash/60' : 'hover:bg-paper-hover',
        )}
      >
        <button
          type="button"
          aria-expanded={aberta}
          onClick={() => p.aoAbrir(aberta ? null : l.id)}
          className="w-full flex items-start gap-2 px-2 py-1.5 text-left cursor-pointer"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium text-ink">
              {p.projeto ? p.nome(outro(l)) : `${p.nome(l.a)} e ${p.nome(l.b)}`}
            </span>
            {!aberta && (
              <span className="flex items-center gap-1.5 text-[11.5px] text-ink-quiet">
                {l.tipos.map((t) => (
                  <Traco key={t} tipo={t} />
                ))}
                <span className="truncate">{rotulo(l.provas[0]!)}</span>
              </span>
            )}
          </span>
          <ChevronDown
            className={cx(
              'w-3.5 h-3.5 mt-1 shrink-0 text-muted transition-transform',
              !aberta && '-rotate-90',
            )}
          />
        </button>
        {aberta && (
          <div className="px-2 pb-2 space-y-2">
            <ul className="m-0 p-0 list-none space-y-2">{l.provas.slice(0, 6).map(prova)}</ul>
            {l.provas.length > 6 && (
              <p className="m-0 pl-6 text-[12px] text-ink-quiet">
                E mais {l.provas.length - 6} provas do mesmo tipo.
              </p>
            )}
            <div className="flex flex-wrap gap-1.5 pl-6">
              {[l.a, l.b]
                .filter((id) => id !== p.projeto?.id)
                .map((id) => (
                  <Button key={id} size="sm" variant="ghost" onClick={() => p.aoProjeto(id)}>
                    <span className="max-w-[150px] truncate">Ir para {p.nome(id)}</span>
                  </Button>
                ))}
              <Button size="sm" variant="ghost" onClick={() => p.aoAvaliar(l)}>
                {l.tipos.includes('declared') ? 'Editar relação' : 'Avaliar na ficha'}
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  };
  const temas = p.temas.filter((t) => p.tipos.has(t.tipo));
  const titulo =
    'flex items-baseline gap-2 m-0 px-2 pb-1 text-[12.5px] font-semibold text-ink break-after-avoid';

  return (
    <>
      <section className="mb-3 break-inside-avoid">
        {p.projeto && (
          <div className="flex items-center gap-1 px-2 pb-1.5">
            <strong className="min-w-0 truncate text-[13px] text-ink">{p.projeto.nome}</strong>
            <button
              type="button"
              aria-label="Ver ligações de todos os projetos"
              title="Ver ligações de todos os projetos"
              onClick={() => p.aoProjeto(null)}
              className="p-0.5 text-muted hover:text-ink cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div role="group" aria-label="Tipos de ligação" className="flex flex-wrap gap-1 px-2">
          {ORDEM_TIPOS.filter((t) => p.contagem[t]).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={p.tipos.has(t)}
              onClick={() => {
                const n = new Set(p.tipos);
                if (!n.delete(t)) n.add(t);
                p.aoTrocarTipos(n);
              }}
              className="inline-flex items-center gap-1.5 rounded-[4px] border border-line-control px-1.5 py-0.5 text-[11.5px] text-ink-quiet opacity-60 cursor-pointer hover:opacity-100 aria-pressed:bg-paper-sunk aria-pressed:text-ink aria-pressed:opacity-100"
            >
              <Traco tipo={t} />
              {TIPOS[t].nome}
              <span className="tabular-nums text-ink-quiet">{p.contagem[t]}</span>
            </button>
          ))}
        </div>
        {p.estado !== 'pronto' && p.estado !== 'sem' && (
          <p role="status" className="m-0 px-2 pt-2 text-[12px] text-ink-quiet">
            {p.estado === 'carregando' ? (
              'Lendo o Graphiti…'
            ) : (
              <>
                O Graphiti não respondeu; estas são só as relações do Bordo.{' '}
                <button
                  type="button"
                  onClick={p.aoTentar}
                  className="text-moss-text underline cursor-pointer"
                >
                  Tentar de novo
                </button>
              </>
            )}
          </p>
        )}
      </section>
      {!p.projeto && temas.length > 0 && (
        <section className="mb-3 break-inside-avoid">
          <h3 className={titulo}>
            Temas em comum
            <span className="font-normal text-[11.5px] text-ink-quiet">acende os projetos no mapa</span>
          </h3>
          <div className="flex flex-wrap gap-1 px-2">
            {temas.slice(0, 18).map((t) => (
              <button
                key={t.id}
                type="button"
                data-tema-comum={t.id}
                aria-pressed={p.tema === t.id}
                onClick={() => p.aoTema(p.tema === t.id ? null : t.id)}
                className="rounded-full border border-line-control px-2 py-0.5 text-[12px] text-ink-soft hover:bg-paper-hover cursor-pointer aria-pressed:bg-moss aria-pressed:border-moss aria-pressed:text-white"
              >
                {t.nome} <span className="tabular-nums opacity-70">{t.projetos.size}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="mb-3">
        <h3 className={titulo}>
          {p.projeto ? 'Ligado a' : 'Ligações mais fortes'}
          <span className="font-normal tabular-nums text-ink-quiet">{p.ligados.length}</span>
        </h3>
        {p.ligados.length ? (
          p.ligados.filter((l, i) => i < quantas || l.id === p.aberta).map(linha)
        ) : (
          <EmptyState
            title="Nenhuma ligação"
            description={
              p.projeto
                ? 'Ligue outro tipo acima ou use "Relacionar a outro item" na ficha.'
                : 'Ligue outro tipo acima ou limpe os filtros.'
            }
          />
        )}
        {p.ligados.length > quantas && (
          <button
            type="button"
            onClick={() => setQuantas(quantas + 20)}
            className="px-2 py-1 text-[12px] text-moss-text hover:underline underline-offset-2 cursor-pointer"
          >
            Mais {Math.min(20, p.ligados.length - quantas)}
          </button>
        )}
      </section>
      {p.projeto && p.mudancas.length > 0 && (
        <section className="mb-3">
          <h3 className={titulo}>
            Mudanças de rumo na memória
            <span className="font-normal tabular-nums text-ink-quiet">{p.mudancas.length}</span>
          </h3>
          {p.mudancas.slice(0, 8).map((c, i) => (
            <div key={i} data-mudanca={c.kind} className="break-inside-avoid px-2 py-1 space-y-0.5">
              <p className="m-0 flex items-baseline gap-2 text-[12.5px] text-ink">
                <span className="min-w-0 flex-1">{maiuscula(c.title)}</span>
                <span className="shrink-0 text-[11.5px] text-ink-quiet tabular-nums">{data(c.end)}</span>
              </p>
              <p className="m-0 text-[12px] text-ink-quiet">
                <span className={c.kind === 'contradição' ? 'text-danger font-medium' : 'font-medium'}>
                  {maiuscula(c.kind)}.
                </span>{' '}
                {c.note}
              </p>
              {[...new Set([c.a, c.b])].map((uid) => botaoConversa(p.conversa(uid), uid))}
            </div>
          ))}
        </section>
      )}
      {p.aoGrafo && (
        <div className="px-2 pb-1">
          <Button size="sm" onClick={() => p.aoGrafo!(p.projeto?.id ?? null)}>
            {p.projeto ? 'Abrir memória no Grafo' : 'Abrir o Grafo'}
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Button>
        </div>
      )}
    </>
  );
}
