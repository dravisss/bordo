import React from 'react';
import { Frame, Button, Badge, ActivityStrip14d } from '@bordo/ui';
import { Switch } from '@/components/ui/switch';
import { ScopeChip } from '@/components/ui/scope-chip';
import { ToolCallCard } from '@/components/agent/tool-call-card';
import { HumanApprovalCard } from '@/components/agent/human-approval-card';
import { CodeBlock } from '@/components/agent/code-block';
import { StreamingIndicator } from '@/components/agent/streaming-indicator';
import { BrailleLoader } from '@/components/loaders/braille-loader';
import { MemoryFactCard } from '@/components/memory/memory-fact-card';
import { TokenBudgetMeter } from '@/components/control-plane/token-budget-meter';

export const DesignTokensAndEditorial = () => (
  <div className="space-y-4 max-w-3xl">
    <Frame title="Identidade Editorial do Bordo" count={4} subtitle="Papel, Verde-Musgo e Marca de Lápis Terracota">
      <div className="flex flex-wrap gap-2 mb-3">
        <Button variant="primary">Ação Primária</Button>
        <Button variant="secondary">Secundária</Button>
        <Button variant="ghost">Texto</Button>
        <Button variant="danger">Urgência</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="moss">Ativo</Badge>
        <Badge tone="terracotta">Orientação</Badge>
        <Badge tone="warn">Atenção</Badge>
        <Badge tone="danger">Erro</Badge>
        <ActivityStrip14d values={[0, 1, 2, 4, 5, 3, 2, 1, 3, 5, 4, 3, 5, 4]} />
        <Switch defaultChecked aria-label="Exemplo de switch oficial shadcn" />
      </div>
    </Frame>
  </div>
);

export const KanshoOfficialAgentOperations = () => (
  <div className="space-y-4 max-w-3xl">
    <div className="flex flex-wrap gap-2">
      <ScopeChip scope="escopo: global" tone="neutral" />
      <ScopeChip scope="projeto: Cardus" tone="allowed" />
      <ScopeChip scope="escrita: restrita" tone="scoped" />
    </div>
    <StreamingIndicator state="streaming" label="Transmitindo resposta do Hermes…" variant="inline" size="sm" />
    <ToolCallCard
      toolName="bordo_diagnostico"
      status="success"
      summary="2 processos · 184 MiB"
      durationMs={340}
      tokens={128}
      input={{ root: '/Users/demo/Apps/cardus' }}
      output={{ rssMiB: 184, ports: [4120] }}
      variant="card"
    />
    <div className="inline-flex items-center gap-2 text-xs text-muted-foreground">
      <BrailleLoader /> Loader oficial Kanshō
    </div>
    <HumanApprovalCard
      agent={{ name: 'Hermes', initials: 'HE' }}
      action="Confirmar remoção de worktree"
      summary="Árvore secundária sem alterações locais pendentes. A branch Git é preservada."
      urgency="medium"
      waitingFor="/Users/demo/Apps/cardus/.worktrees/old-indexer"
      staticPreview
    />
  </div>
);

export const KanshoOfficialMemoryAndBudget = () => (
  <div className="space-y-4 max-w-3xl">
    <TokenBudgetMeter scope="24h · Hermes / DeepSeek Flash" used={2} max={6} />
    <MemoryFactCard
      fact={{
        id: 'dec-1',
        fact: 'Usar SQLite WAL + FTS5 como índice primário offline — mantém p95 < 10ms em 10k episódios.',
        scope: 'user-scoped',
        state: 'active',
        owner: 'Cardus',
        confidence: 1,
        source: 'Hermes · cardus-perf-01',
        createdAt: '2026-12-20T15:00:00Z',
        reversible: false,
      }}
    />
    <CodeBlock
      filename="benchmark-sqlite-fts5.md"
      language="markdown"
      showLineNumbers
      code={'# Benchmark FTS5\n- 10.000 episódios indexados\n- p95 = 6.2ms\n- WAL = 14 MB'}
    />
  </div>
);
