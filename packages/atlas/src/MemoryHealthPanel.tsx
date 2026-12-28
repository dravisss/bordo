import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import type { MemoryHealth } from './universeModel';

const number = new Intl.NumberFormat('pt-BR');
const date = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const money = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function MemoryHealthPanel({ health, names, close, choose }: {
  health: MemoryHealth;
  names: Map<string, string>;
  close: () => void;
  choose: (pid: string) => void;
}) {
  const [missingOnly, setMissingOnly] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => { back.current?.focus({ preventScroll: true }); }, []);
  const at = Date.parse(health.at);
  const covered = health.direct + health.recovered;
  const audit = health.audit.filter(row => names.has(row.pid));
  const missing = audit.filter(row => row.count === 0);
  const rows = missingOnly ? missing : audit;
  return (
    <aside id="ug-health" className="ug-index ug-health" aria-label="Saúde da memória"
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <button ref={back} className="ug-back" onClick={close}>
        <ArrowLeft size={14}/> Voltar ao grafo
      </button>
      <h2 className="ug-name">Saúde da memória</h2>
      <div className="ug-rows">
        <p>{Number.isFinite(at) ? 'Última leitura em ' + date.format(at) : 'Aguardando a primeira leitura'}</p>
        {health.curation && <section>
          <strong>Curadoria de sessões</strong>
          <dl>
            <dt>Conversas de trabalho</dt><dd>{health.curation.work ?? 0}</dd>
            <dt>Execuções delegadas</dt><dd>{health.curation.execution ?? 0}</dd>
            <dt>Testes e rotinas</dt><dd>{(health.curation.test ?? 0)+(health.curation.automation ?? 0)}</dd>
            <dt>A conferir</dt><dd>{(health.curation.review ?? 0)+(health.curation.casual ?? 0)}</dd>
          </dl>
          <p>Só conversas de trabalho alimentam as sugestões. Em Sessões, escolha Histórico completo para revisar a classificação.</p>
        </section>}
        <section>
          <strong>{covered} de {health.active} projetos ativos com fonte</strong>
          <div className="ug-meter" aria-hidden="true">
            <span style={{ width: (health.direct / (health.active || 1)) * 100 + '%' }}/>
            <span style={{ width: (health.recovered / (health.active || 1)) * 100 + '%' }}/>
          </div>
          <dl>
            <dt>Com fonte direta</dt><dd>{health.direct}</dd>
            <dt>Com fonte recuperada apenas</dt><dd>{health.recovered}</dd>
            <dt>Só sugestões</dt><dd>{health.suggested ?? 0}</dd>
            <dt>Sem vínculo</dt><dd>{Math.max(0, health.unmatched - (health.suggested ?? 0))}</dd>
          </dl>
        </section>
        <section>
          <strong>{number.format(health.processed)} leituras de conversas</strong>
          <p>{Object.entries(health.sources).map(([name, n]) => name + ' ' + number.format(n)).join(' · ')}</p>
          <dl>
            <dt>Na fila</dt><dd>{health.queue}</dd>
            <dt>Filtros de privacidade</dt><dd>{health.excluded}</dd>
            <dt>Falhas</dt><dd>{health.errors}</dd>
          </dl>
          <p>Atualização local a cada 15 minutos, em média, com o Bordo aberto.</p>
          <div className="ug-budget">
            <strong>Go · histórico</strong>
            <div>{health.spent == null ? 'Consumo indisponível' : 'US$ ' + money.format(health.spent)} · teto de US$ 5</div>
            <small>A atualização automática não usa o Go.</small>
          </div>
        </section>
        {audit.length > 0 && <section>
          <strong>Projetos investigados · {audit.length}</strong>
          <div className="ug-modes">
            <button aria-pressed={!missingOnly} onClick={() => setMissingOnly(false)}>Todos</button>
            <button aria-pressed={missingOnly} onClick={() => setMissingOnly(true)}>Sem fonte · {missing.length}</button>
          </div>
          {rows.length === 0 && <p>Todos os projetos investigados têm fontes.</p>}
          {rows.map(row => (
            <button key={row.pid} className="ug-row" data-audit-project={row.pid} onClick={() => choose(row.pid)}>
              <span>
                <b>{names.get(row.pid)}</b>
                <small>{row.count === 1 ? '1 conversa' : row.count + ' conversas'} · {row.reason}</small>
              </span>
              <ChevronRight size={14}/>
            </button>
          ))}
        </section>}
      </div>
    </aside>
  );
}
