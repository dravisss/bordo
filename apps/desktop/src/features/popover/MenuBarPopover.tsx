import { isWorkConversation } from '@bordo/domain';
import React, { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { Badge, Button, EntityRow } from '@bordo/ui';
import { useBordoStore } from '../../store/useBordoStore';
import { invokeNative } from '../../bridge/client';

export function MenuBarPopover() {
  const { dataset, hydrateFromNative, loading } = useBordoStore();
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [busy, wait] = useState(false);
  useEffect(() => {
    void hydrateFromNative();
  }, [hydrateFromNative]);
  const pending = dataset.attention.filter((a) => !a.resolved);
  const active = dataset.environment.processes.filter((p) => p.state === 'active');
  const projects = dataset.projects.filter((p) => p.pinned || (p.status === 'active' && !p.portfolioHidden));
  const sessions = dataset.sessions
    .filter(isWorkConversation)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const open = (view?: string, projectId?: string, sessionUid?: string) =>
    void invokeNative('openCentral', { view, projectId, sessionUid });
  async function capture() {
    if (busy || !text.trim()) return;
    wait(true);
    setStatus('Salvando…');
    try {
      const reply = await invokeNative<{ ok?: boolean; error?: string }>('captureFromMenu', {
        text: text.trim(),
      });
      if (reply?.ok) {
        setStatus('Salva em Notas e Soltas.');
        setText('');
      } else setStatus(reply?.error || 'Sem confirmação. Confira as notas antes de repetir.');
    } catch {
      setStatus('Conexão interrompida. A nota permanece aqui.');
    } finally {
      wait(false);
    }
  }
  return (
    <div className="h-full bg-paper p-3.5 flex flex-col gap-2 overflow-auto">
      <header className="flex items-center justify-between">
        <div className="font-editorial text-[22px] text-ink leading-none">
          bordo<span className="text-terracotta">.</span>
        </div>
        <Button size="sm" variant="primary" onClick={() => open()}>
          Abrir Central <ArrowUpRight className="w-3.5 h-3.5" />
        </Button>
      </header>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" onClick={() => open('projects')}>
          Projetos
        </Button>
        <Button size="sm" onClick={() => open('sessions')}>
          Sessões
        </Button>
        <Button size="sm" onClick={() => open('chat')}>
          Chat
        </Button>
        <Button size="sm" onClick={() => open('assistant')}>
          Assistente
        </Button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void capture();
        }}
        className="flex items-center gap-1.5 bg-card border border-line-input rounded-[6px] px-2.5 py-1.5"
      >
        <input
          autoFocus
          disabled={busy}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setStatus('');
          }}
          aria-label="Nota rápida"
          placeholder="Capturar nota rápida…"
          className="flex-1 min-w-0 bg-transparent border-0 text-[13px] text-ink"
        />
        <Button size="sm" variant="primary" type="submit" disabled={busy || !text.trim()}>
          Salvar
        </Button>
      </form>
      {status && (
        <div role="status" className="text-[12px]">
          {status}
        </div>
      )}
      {loading ? (
        <div role="status">Carregando índice…</div>
      ) : (
        <>
          <button
            type="button"
            className="flex items-center justify-between rounded-[6px] bg-card border border-line px-3 py-2 cursor-pointer text-[13px] hover:bg-paper-hover"
            onClick={() => open('attention')}
          >
            <span className="truncate">{pending[0]?.title ?? 'Consultar fila de atenção'}</span>
            <Badge tone={pending.length ? 'warn' : 'neutral'}>{pending.length} alertas</Badge>
          </button>
          <div className="px-2">
            <button
              className="font-editorial text-[17px] text-ink cursor-pointer"
              onClick={() => open('projects')}
            >
              Projetos recentes ↗
            </button>
            {projects.slice(0, 3).map((p) => (
              <EntityRow
                key={p.id}
                title={p.name}
                meta={p.nextStep || sessions.find((s) => s.projectId === p.id)?.title}
                right={p.pinned ? 'Fixado' : '↗'}
                onClick={() => open('project', p.id)}
              />
            ))}
            <button
              className="font-editorial text-[17px] text-ink cursor-pointer mt-2"
              onClick={() => open('sessions')}
            >
              Últimas sessões ↗
            </button>
            {sessions.slice(0, 3).map((s) => (
              <EntityRow
                key={s.uid}
                title={s.title}
                meta={s.projectName}
                right={s.tool}
                onClick={() => open('sessions', s.projectId, s.uid)}
              />
            ))}
            <button
              className="font-editorial text-[17px] text-ink cursor-pointer mt-2"
              onClick={() => open('environment')}
            >
              Processos ativos · {active.length} ↗
            </button>
            {active.slice(0, 3).map((p) => (
              <EntityRow
                key={p.pid}
                title={p.projectName || p.name}
                meta={p.name + ' · PID ' + p.pid}
                right={p.rssMiB + ' MiB'}
                onClick={() => open('environment')}
              />
            ))}
          </div>
          <div className="mt-auto flex justify-between text-[11.5px] text-muted pt-1">
            <span>Índice · {new Date(dataset.generatedAt).toLocaleTimeString('pt-BR')}</span>
            <span>⌃⌥B alterna</span>
          </div>
        </>
      )}
    </div>
  );
}
