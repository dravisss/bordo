import { useGraphHealth } from './useGraphHealth';
import { loadModelCatalog } from '../../bridge/client';
import React, { useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Star, Terminal } from 'lucide-react';
import { GenUIRenderer, renderSafeMarkdown } from '@bordo/agent-ui';
import {
  ActivityStrip14d,
  Badge,
  Button,
  EmptyState,
  EntityRow,
  Frame,
  InlineEdit,
  PillFilter,
  cx,
} from '@bordo/ui';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Switch } from '@/components/ui/switch';
import { BrailleLoader } from '@/components/loaders/braille-loader';
import { TokenBudgetMeter } from '@/components/control-plane/token-budget-meter';
import { SetupCheckRow } from '@/components/shell/setup-check-row';
import { SkillsUsageBars } from '../core/VisualWidgets';
import { useBordoStore } from '../../store/useBordoStore';

export { MemoryView } from './MemoryView';
export { EnvironmentView } from './EnvironmentView';
import { HermesSettings } from './HermesPanel';
import { ModelSettings } from '@bordo/agent-ui';
import { invokeNative } from '../../bridge/client';

export function SkillsView() {
  const { dataset, toggleSkillFavorite, createRoom, setDraft, navigate, notify } = useBordoStore();
  const [q, setQ] = useState('');
  const [origin, setOrigin] = useState<string>('all');
  const [scope, setScope] = useState('all');
  const [reading, setReading] = useState(false);
  React.useEffect(() => {
    if (parentRef.current) parentRef.current.scrollTop = 0;
  }, [q, scope, origin]);
  const [inspectSkill, setInspectSkill] = useState<{ name: string; content: string } | null>(null);
  const parentRef = useRef<HTMLDivElement>(null);

  const openSkillInstructions = async (name: string, path: string) => {
    if (reading) return;
    setReading(true);
    const skill = dataset.skills.find((s) => s.path === path) as { projectRoot?: string } | undefined;
    const res = await invokeNative<{ content?: string; error?: string; truncated?: boolean }>(
      'skillRead',
      { path, projectRoot: skill?.projectRoot },
    );
    setReading(false);
    if (res?.content) {
      setInspectSkill({
        name,
        content: res.content + (res.truncated ? '\n\n[Prévia limitada a 14 mil caracteres]' : ''),
      });
    } else {
      notify(res?.error || 'Não foi possível ler o arquivo SKILL.md.');
    }
  };

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return dataset.skills.filter((s) => {
      if (scope === 'favorites' && !s.favorite) return false;
      if (scope === 'project' && s.scope !== 'project') return false;
      if (scope === 'global' && s.scope !== 'global') return false;
      if (origin !== 'all' && s.origin !== origin) return false;
      if (
        term &&
        !s.name.toLowerCase().includes(term) &&
        !s.description.toLowerCase().includes(term) &&
        !s.path.toLowerCase().includes(term)
      ) {
        return false;
      }
      return true;
    });
  }, [dataset.skills, q, origin, scope]);

  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 68,
    overscan: 6,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-editorial text-[30px] text-ink m-0">Skills</h1>
          <p className="text-[13.5px] text-ink-quiet mt-1 mb-0">
            Busque pelo nome, descrição ou pasta. Abra uma skill para ler as instruções locais.
          </p>
        </div>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar skill…"
          className="rounded-[5px] border border-line-input bg-card px-3 py-1.5 text-[13px] w-56"
        />
      </div>

      <SkillsUsageBars
        skills={dataset.skills}
        sessions={dataset.sessions}
        onOpenAtlas={() => navigate('atlas')}
        onSelectSkill={(name) => setQ(name)}
      />

      <div className="flex flex-wrap gap-1.5">
        {['all', 'Shared', 'Hermes', 'Codex', 'Claude', 'Antigravity'].map((o) => (
          <PillFilter key={o} active={origin === o} onClick={() => setOrigin(o)}>
            {o === 'all' ? 'Todas' : o === 'Shared' ? 'Compartilhadas' : o}
          </PillFilter>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {Object.entries({
          all: 'Todo o catálogo',
          favorites: 'Favoritas',
          project: 'Criadas nos projetos',
          global: 'Globais',
        }).map(([id, label]) => (
          <PillFilter key={id} active={scope === id} onClick={() => setScope(id)}>
            {label}
          </PillFilter>
        ))}
      </div>
      {reading && (
        <p role="status" className="m-0 inline-flex items-center gap-1.5 text-[12px] text-ink-quiet">
          <BrailleLoader />
          <span>Lendo instruções…</span>
        </p>
      )}
      <Sheet open={Boolean(inspectSkill)} onOpenChange={(o) => !o && setInspectSkill(null)}>
        <SheetContent>
          {inspectSkill && (
            <>
              <SheetHeader>
                <SheetTitle>/{inspectSkill.name}</SheetTitle>
                <SheetDescription>Instruções lidas sob demanda do catálogo local</SheetDescription>
              </SheetHeader>
              <div
                className="bordo-md text-[13px] bg-paper p-3.5 rounded-[6px] border border-border overflow-auto"
                dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(inspectSkill.content) }}
              />
            </>
          )}
        </SheetContent>
      </Sheet>
      <Frame title="Catálogo" count={filtered.length}>
        {!filtered.length && (
          <EmptyState
            title="Nenhuma skill encontrada"
            description="Confira o escopo ou use outro termo."
          />
        )}
        <div ref={parentRef} className="max-h-[440px] overflow-y-auto overflow-x-hidden">
          <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
            {virtualizer.getVirtualItems().map((vi) => {
              const sk = filtered[vi.index]!;
              return (
                <div
                  key={sk.id}
                  data-index={vi.index}
                  ref={virtualizer.measureElement}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${vi.start}px)`,
                  }}
                >
                  <EntityRow
                    onClick={() => void openSkillInstructions(sk.name, sk.path)}
                    title={
                      <span className="inline-flex items-center gap-2">
                        <span className="font-mono text-moss-text">/{sk.name}</span>
                        <Badge tone="neutral">
                          {sk.origin === 'Shared' ? 'Compartilhada' : sk.origin}
                        </Badge>
                        {sk.scope === 'project' && (
                          <Badge tone="moss">
                            {dataset.projects.find(
                              (p) => p.id === (sk as { projectId?: string }).projectId,
                            )?.name ?? 'Projeto'}
                          </Badge>
                        )}
                        {sk.aoExclusive && <Badge tone="warn">Exclusiva AO</Badge>}
                      </span>
                    }
                    meta={sk.description}
                    actions={
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={(sk.favorite ? 'Remover favorita ' : 'Favoritar ') + sk.name}
                          onClick={() => toggleSkillFavorite(sk.id)}
                        >
                          <Star
                            className={cx(
                              'w-3.5 h-3.5',
                              sk.favorite && 'text-terracotta fill-terracotta',
                            )}
                          />
                        </Button>
                        {!sk.aoExclusive && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              const projectId = (sk as { projectId?: string }).projectId;
                              const id = createRoom({
                                projectId,
                                title: 'Skill /' + sk.name,
                                participants: [
                                  sk.origin === 'Shared' ? (sk.compatibleWith[0] ?? 'Codex') : sk.origin,
                                ],
                              });
                              setDraft(id, `/${sk.name} `);
                              navigate('chat');
                            }}
                          >
                            <Terminal className="w-3 h-3" /> Usar no Chat
                          </Button>
                        )}
                      </>
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      </Frame>
    </div>
  );
}

type ContinuousStatus = {
  enabled: boolean; state: string; spent: number; held?: number; cap: number; calls: number;
  notes: number; captured: number; queue: number; errors: number; at?: string; last?: number;
};

function ContinuousMemory() {
  const [data,setData] = useState<ContinuousStatus>();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState(false);
  const read = async (enabled?: boolean) => {
    setBusy(true);
    try {
      const reply = await invokeNative<ContinuousStatus>('reflectionStatus', enabled === undefined ? {} : {enabled});
      if (!reply || typeof reply.spent !== 'number') throw Error();
      setData(reply);
      setError(false);
    } catch { setError(true); }
    finally { setBusy(false); }
  };
  React.useEffect(() => { void read(); },[]);
  const messages: Record<string,string> = {
    idle:'Sem trechos novos elegíveis', waiting:'Aguardando próxima leitura', ok:'Última análise concluída',
    budget:'Teto atingido ou sem margem para o próximo lote', quota:'Pausa preventiva pela franquia do Go',
    review:'Envio interrompido. Confira o recibo antes de retomar.', unavailable:'Hermes ou Go indisponível',
  };
  return <Frame title="Memória contínua" variant="sunk">
    {data && <div className="space-y-3 text-[13px]">
      <div><strong>Captura local</strong> · {data.captured ?? 0} mensagens desde a ativação
        <p className="text-xs text-ink-quiet">Índice a cada 90 s com o Bordo aberto. Memória a cada 15 min. O Antigravity fornece prévias.</p>
        {data.at && <p className="text-xs text-ink-quiet">Última leitura às {new Date(data.at).toLocaleTimeString('pt-BR')} · fila {data.queue} · erros {data.errors}</p>}
      </div>
      <div className="border-t border-line-soft pt-3">
        <strong>Hermes · DeepSeek Flash</strong> · {data.enabled ? messages[data.state] ?? 'Aguardando' : 'Pausado'}
        <p className="text-xs text-ink-quiet">Só trechos filtrados dos projetos autorizados seguem para o Go. Pausar mantém a captura local.</p>
        <p className="mt-2">{data.notes} sínteses · US$ {data.spent.toFixed(4).replace('.',',')} de US$ {data.cap} acumulados</p>
        {!!data.held && <p className="text-xs text-ink-quiet">Inclui US$ {data.held.toFixed(6).replace('.',',')} reservados sem recibo.</p>}
        {data.last && <p className="text-xs text-ink-quiet">Última análise em {new Date(data.last*1000).toLocaleString('pt-BR')}</p>}
      </div>
      <Button size="sm" variant="secondary" disabled={busy} onClick={()=>void read(!data.enabled)}>
        {data.enabled ? 'Pausar análise da memória' : 'Retomar análise da memória'}
      </Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={()=>void read()}>Atualizar</Button>
    </div>}
    {error ? <p role="alert">Não foi possível confirmar o estado da memória.</p> : !data && <p>Consultando a memória local…</p>}
  </Frame>;
}

export function SettingsView() {
  const graph = useGraphHealth();
  const [hotkey,setHotkey]=useState('');
  React.useEffect(()=>{void invokeNative<{key:string}>('shortcut').then(r=>setHotkey(r?.key??''))},[]);
  const {
    preferences,
    refreshing,
    setModel,
    setEffort,
    toggleHermesPause,
    updatePreferences,
    dataset,
    refreshClientHealth,
    triggerRefreshIndex,
    navigate,
    notify,
  } = useBordoStore();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="font-editorial text-[30px] text-ink m-0">Preferências</h1>
          <p className="text-[13.5px] text-ink-quiet mt-1 mb-0">
            Modelos econômicos por cliente, cota do Hermes, conexões do Mac e privacidade.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => navigate('catalog')}>
          Abrir Catálogo do Design System ↗
        </Button>
      </div>

      <div className="flex gap-3 items-center text-sm">
        <label htmlFor="shortcut">Atalho da barra do Mac</label>
        <select className="p-1 border rounded border-line bg-card" value={hotkey} id="shortcut" onChange={async e=>{
          const key=e.target.value;
          const result=await invokeNative<{key:string}>('shortcut',{key});
          if(result?.key!==key)notify('Atalho indisponível. A combinação anterior foi mantida.');
          setHotkey(result?.key??hotkey);
        }}>
          {!hotkey&&<option value="">Sem registro</option>}
          {['B','J','K','O'].map(k=><option key={k} value={k}>⌃ ⌥ {k}</option>)}
        </select>
      </div>
      <Frame title="Modelos e Esforço por Harness">
        <ModelSettings preferences={preferences} loadModels={loadModelCatalog} setModel={setModel} setEffort={setEffort} />
      </Frame>

      <ContinuousMemory />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Frame title="Sugestões de projetos · Hermes" variant="sunk">
          <div className="space-y-3 text-[13px]">
            <HermesSettings />
            <TokenBudgetMeter
              scope="24h · Hermes / DeepSeek Flash"
              used={preferences.hermesAuto.usedLast24h}
              max={preferences.hermesAuto.limit24h}
            />
            <div className="flex items-center justify-between">
              <span>Rotina automática ativa</span>
              <Switch
                aria-label="Alternar rotina automática do Hermes"
                checked={!preferences.hermesAuto.paused}
                onCheckedChange={() => toggleHermesPause()}
              />
            </div>
            <div className="flex items-center justify-between pt-2">
              <Button size="sm" variant="secondary" onClick={toggleHermesPause}>
                {preferences.hermesAuto.paused
                  ? 'Retomar rotina automática'
                  : 'Pausar rotina automática'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  updatePreferences({
                    density: preferences.density === 'comfortable' ? 'compact' : 'comfortable',
                  })
                }
              >
                {preferences.density === 'comfortable' ? 'Compactar linhas' : 'Ampliar linhas'}
              </Button>
            </div>
          </div>
        </Frame>

        <Frame title="Conexões deste Mac" variant="sunk">
          <div className="space-y-2 text-[13px]">
            <SetupCheckRow
              status={preferences.connectors.api8090Online ? 'ok' : 'pending'}
              title="API do Bordo"
              description={
                preferences.connectors.api8090Online ? 'Online no índice' : 'Usando acervo local'
              }
            />
            <SetupCheckRow
              status={preferences.connectors.claudeLoggedIn === 'yes' ? 'ok' : 'pending'}
              title="Claude Code CLI"
              description={
                preferences.connectors.claudeLoggedIn === 'yes'
                  ? 'Conectado'
                  : preferences.connectors.claudeLoggedIn === 'unknown'
                    ? 'Sem verificação'
                    : 'Verificar login'
              }
            />
            <SetupCheckRow
              status={preferences.connectors.accessibilityGranted ? 'ok' : 'fail'}
              title="Acessibilidade (Antigravity)"
              description={
                preferences.connectors.accessibilityGranted ? 'Autorizada' : 'Requer autorização'
              }
            />
            {!preferences.connectors.accessibilityGranted && <details className="text-xs text-ink-quiet leading-relaxed">
              <summary className="cursor-pointer text-moss">Como autorizar o Bordo para abrir conversas?</summary>
              <p className="my-2">Em Ajustes do Sistema → Privacidade e Segurança → Acessibilidade, adicione a versão em uso. Se a chave já estiver ligada após uma atualização, remova a entrada antiga com − e adicione este aplicativo com +. Depois, clique em Verificar conexões.</p>
              <Button size="sm" onClick={()=>void invokeNative('showInstalledApp')}>Mostrar este Bordo no Finder</Button>
            </details>}
            <SetupCheckRow
              status={graph.ready ? 'ok' : 'skipped'}
              title="Graphiti"
              description={graph.label}
            />
            <div className="border-t border-line-soft pt-2 text-[12px] text-ink-quiet">
              Sessões indexadas · última leitura em{' '}
              {new Date(dataset.generatedAt).toLocaleString('pt-BR')}. A contagem independe do login.
            </div>
            {(['Codex', 'Claude', 'Hermes', 'Antigravity'] as const).map((h) => (
              <div className="flex justify-between" key={h}>
                <span>{h}</span>
                <span>{dataset.sessions.filter((s) => s.tool === h).length}</span>
              </div>
            ))}
            <div className="pt-2 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void refreshClientHealth();
                  notify('Verificando Claude Code e Acessibilidade…');
                }}
              >
                Verificar conexões
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={refreshing}
                onClick={() => void triggerRefreshIndex()}
              >
                {refreshing ? 'Atualizando índice…' : 'Atualizar índice do Mac'}
              </Button>
            </div>
          </div>
        </Frame>
      </div>
    </div>
  );
}

export function DesignSystemCatalogView() {
  const [sampleText, setSampleText] = useState('Revisar arquitetura do Atlas sem iframe.');
  return (
    <div className="space-y-4">
      <div>
        <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-terracotta">
          @bordo/ui · Biblioteca Viva
        </div>
        <h1 className="font-editorial text-[30px] text-ink m-0">Catálogo do Design System</h1>
        <p className="text-[13.5px] text-ink-quiet mt-1 mb-0">
          Tokens, regras editoriais do Caderno de Bordo, componentes interativos, casos extremos e prova
          de Markdown/GenUI.
        </p>
      </div>

      <Frame title="Paleta e Regras Nomeadas">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[12px]">
          {[
            ['Papel', '#f7f8f4'],
            ['Papel Afundado', '#edf1eb'],
            ['Tinta', '#26312d'],
            ['Verde-Musgo (Ação)', '#315c4c'],
            ['Musgo Lavado', '#e3ece6'],
            ['Terracota (Lápis)', '#be6f50'],
            ['Vermelho-Argila', '#a6412e'],
            ['Âmbar Queimado', '#9a6a12'],
          ].map(([name, hex]) => (
            <div key={name} className="rounded-[6px] border border-line overflow-hidden bg-card">
              <div className="h-9" style={{ backgroundColor: hex }} />
              <div className="p-2">
                <div className="font-medium text-ink">{name}</div>
                <div className="font-mono text-[11px] text-muted">{hex}</div>
              </div>
            </div>
          ))}
        </div>
      </Frame>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Frame title="Controles e Badges">
          <div className="flex flex-wrap gap-2 mb-3">
            <Button variant="primary">Ação Primária</Button>
            <Button variant="secondary">Secundária</Button>
            <Button variant="ghost">Texto</Button>
            <Button variant="danger">Urgência</Button>
          </div>
          <div className="flex flex-wrap gap-1.5 mb-4">
            <Badge tone="neutral">Neutro</Badge>
            <Badge tone="moss">Concluído</Badge>
            <Badge tone="terracotta">Orientação</Badge>
            <Badge tone="warn">Atenção</Badge>
            <Badge tone="danger">Atraso</Badge>
          </div>
          <InlineEdit
            label="Edição inline com Desfazer"
            value={sampleText}
            placeholder="Clique para editar…"
            onSave={setSampleText}
          />
        </Frame>

        <Frame title="Casos Extremos e Faixa 14d" variant="sunk">
          <EntityRow
            title="Título intencionalmente longo com mais de 140 caracteres para validar truncamento limpo sem quebrar colunas laterais nem cortar botões de ação em 990px"
            meta="Metadado extenso · /Users/demo/Apps/Bordo/bordo-next/packages/ui/src/index.tsx"
            right={<ActivityStrip14d values={[0, 1, 2, 4, 5, 3, 2, 0, 1, 4, 5, 5, 4, 3]} />}
          />
          <div className="mt-3 pt-3 border-t border-line-soft">
            <div className="text-[11.5px] font-semibold text-ink-quiet mb-1">
              Prova de Markdown seguro (XSS bloqueado + fence em streaming):
            </div>
            <div
              className="bordo-md text-[12.5px] bg-card border border-line rounded-[5px] p-2.5"
              dangerouslySetInnerHTML={{
                __html: renderSafeMarkdown(
                  '**Negrito** <img src=x onerror=alert(1)> e bloco aberto:\n```ts\nconst ok = true',
                  true,
                ),
              }}
            />
          </div>
        </Frame>
      </div>

      <Frame title="Prova de GenUI (@json-render/react)">
        <GenUIRenderer
          spec={{
            root: 'diag',
            elements: {
              diag: {
                type: 'DiagnosticTable',
                props: {
                  projectName: 'Diagnóstico de processos',
                  sampledAt: '01:32:00',
                  diskFreeGiB: 15.0,
                  processes: [
                    {
                      pid: 48210,
                      name: 'cardus-worker',
                      rssMiB: 184,
                      cpuPercent: 2.4,
                      ports: [4120],
                      state: 'active',
                    },
                  ],
                  scope: 'Componente declarativo auditado no catálogo.',
                },
              },
            },
          }}
        />
      </Frame>
    </div>
  );
}
