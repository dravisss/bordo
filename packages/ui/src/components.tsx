import React, { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Popover from '@radix-ui/react-popover';
import * as Tabs from '@radix-ui/react-tabs';
import { X, Undo2, Check } from 'lucide-react';
import type { HarnessId } from '@bordo/domain';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Moldura editorial do Bordo ("Região comum" + "Figura e fundo"):
 * - primary: fundo branco com filete 1px (figura)
 * - sunk: Papel Afundado sem borda (fundo recuado)
 */
export function Frame({
  title,
  count,
  subtitle,
  action,
  variant = 'primary',
  className,
  children,
}: {
  title?: string;
  count?: number | string;
  subtitle?: string;
  action?: React.ReactNode;
  variant?: 'primary' | 'sunk';
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={cx(
        'rounded-[8px] px-5 py-4',
        variant === 'primary'
          ? 'bg-card border border-line'
          : 'bg-paper-sunk border border-transparent',
        className,
      )}
    >
      {(title || action) && (
        <header className="flex flex-wrap items-baseline justify-between gap-2 pb-3 mb-3 border-b border-line-soft">
          <div className="min-w-0">
            {title && (
              <h2 className="font-editorial text-[20px] font-medium leading-tight text-ink inline-flex items-baseline gap-2">
                <span>{title}</span>
                {count !== undefined && (
                  <span className="font-sans text-[12px] font-medium text-muted tabular-nums">
                    {count}
                  </span>
                )}
              </h2>
            )}
            {subtitle && <p className="text-[12.5px] text-ink-quiet mt-0.5 mb-0">{subtitle}</p>}
          </div>
          {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

/**
 * Botão seguindo "A Regra do Verde que Age" e "A Regra do Plano em Repouso".
 */
export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
}) {
  return (
    <button
      type={props.type ?? 'button'}
      {...props}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-[5px] font-medium transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' ? 'px-2.5 py-1 text-[12.5px]' : 'px-3.5 py-2 text-[13.5px]',
        variant === 'primary' && 'bg-moss text-white hover:bg-moss-deep',
        variant === 'secondary' &&
          'bg-card text-ink border border-line-control hover:bg-paper-hover',
        variant === 'ghost' && 'bg-transparent text-ink-quiet hover:text-ink hover:bg-paper-hover',
        variant === 'danger' &&
          'bg-danger-wash text-danger border border-danger/20 hover:bg-danger hover:text-white',
        className,
      )}
    />
  );
}

export function Badge({
  tone = 'neutral',
  className,
  children,
}: {
  tone?: 'neutral' | 'moss' | 'terracotta' | 'warn' | 'danger';
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium leading-4 whitespace-nowrap',
        tone === 'neutral' && 'bg-paper-sunk text-ink-soft border border-line-soft',
        tone === 'moss' && 'bg-moss-wash text-moss-text',
        tone === 'terracotta' && 'bg-paper-sunk text-terracotta border border-terracotta/25',
        tone === 'warn' && 'bg-warn-wash text-warn',
        tone === 'danger' && 'bg-danger-wash text-danger',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PillFilter({
  active,
  onClick,
  children,
}: {
  active?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium border transition-colors duration-150 cursor-pointer whitespace-nowrap',
        active
          ? 'bg-moss text-white border-moss'
          : 'bg-card text-ink-soft border-line-control hover:bg-paper-hover hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

export function AgentBadge({ agent }: { agent: HarnessId | 'Pi' }) {
  const tone =
    agent === 'Hermes'
      ? 'moss'
      : agent === 'Codex'
        ? 'neutral'
        : agent === 'Claude'
          ? 'terracotta'
          : 'warn';
  return <Badge tone={tone}>{agent}</Badge>;
}

export function ProvenanceTag({
  provenance,
}: {
  provenance: 'local-sqlite' | 'api-bordo' | 'graphiti' | 'inferred';
}) {
  const map = {
    'local-sqlite': { label: 'SQLite local', tone: 'moss' as const },
    'api-bordo': { label: 'API Bordo', tone: 'neutral' as const },
    graphiti: { label: 'Graphiti', tone: 'terracotta' as const },
    inferred: { label: 'Inferência', tone: 'warn' as const },
  };
  const info = map[provenance];
  return <Badge tone={info.tone}>{info.label}</Badge>;
}

/**
 * Linha de lista editorial: conteúdo primeiro, ações secundárias reveladas em hover/foco.
 */
export function EntityRow({
  title,
  meta,
  right,
  actions,
  onClick,
  active,
  className,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  right?: React.ReactNode;
  actions?: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}) {
  return (
    <div
      onClick={onClick}
      className={cx(
        'group flex items-center justify-between gap-3 border-b border-line-soft last:border-b-0 px-2 -mx-2 rounded-[5px] transition-colors',
        onClick && 'cursor-pointer hover:bg-paper-hover',
        active && 'bg-moss-wash/60',
        className,
      )}
      style={{ paddingTop: 'var(--bordo-density-row)', paddingBottom: 'var(--bordo-density-row)' }}
    >
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium text-ink truncate">{title}</div>
        {meta && <div className="text-[12px] text-ink-quiet truncate mt-0.5">{meta}</div>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {actions && (
          <div
            className="flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity"
            onClick={(e) => e.stopPropagation()}
          >
            {actions}
          </div>
        )}
        {right && <div className="text-[12px] text-ink-quiet tabular-nums">{right}</div>}
      </div>
    </div>
  );
}

/**
 * Edição inline click-to-edit com salvamento imediato e Desfazer.
 */
export function InlineEdit({
  label,
  value,
  placeholder,
  multiline = false,
  onSave,
}: {
  label: string;
  value: string;
  placeholder: string;
  multiline?: boolean;
  onSave: (next: string) => void | Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [previous, setPrevious] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [base, setBase] = useState(value);
  const long = multiline && value.length > 700;
  const boundary = value.lastIndexOf('\n\n', 850);
  const preview = long && !expanded
    ? boundary > 300 ? value.slice(0, boundary) : value.slice(0, 700).replace(/\s+\S*$/, '') + '…'
    : value;
  const commit = async () => {
    if (saving || base !== value) return;
    if (draft !== value) {
      setSaving(true);
      try {
        const result = onSave(draft);
        if (result && !(await result)) return;
        setPrevious(value);
      } finally {
        setSaving(false);
      }
    }
    setEditing(false);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-ink-quiet">
          {label}
        </span>
        {previous !== null && !editing && (
          <button
            type="button"
            onClick={() => {
              void onSave(previous);
              setDraft(previous);
              setPrevious(null);
            }}
            className="inline-flex items-center gap-1 text-[11.5px] text-terracotta hover:underline cursor-pointer"
          >
            <Undo2 className="w-3 h-3" /> Desfazer edição
          </button>
        )}
      </div>
      {editing ? (
        <div className="space-y-2">
          {multiline ? (
            <textarea
              autoFocus
              disabled={saving}
              rows={8}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') commit();
                if (e.key === 'Escape') {
                  setDraft(value);
                  setEditing(false);
                }
              }}
              className="w-full rounded-[5px] border border-line-input bg-card px-3 py-2 text-[13.5px] text-ink"
            />
          ) : (
            <input
              autoFocus
              disabled={saving}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commit();
                if (e.key === 'Escape') {
                  setDraft(value);
                  setEditing(false);
                }
              }}
              className="w-full rounded-[5px] border border-line-input bg-card px-3 py-1.5 text-[13.5px] text-ink"
            />
          )}
          <div className="flex items-center gap-2">
            {base !== value && <p role="alert">O conteúdo mudou. Copie seu rascunho e reabra a edição para comparar.</p>}
            <Button size="sm" variant="primary" disabled={saving || base !== value} onClick={commit}>
              <Check className="w-3.5 h-3.5" /> Salvar
            </Button>
            <Button
              size="sm"
              disabled={saving}
              variant="ghost"
              onClick={() => {
                setDraft(value);
                setEditing(false);
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDraft(value);
            setBase(value);
            setEditing(true);
          }}
          className="w-full text-left rounded-[5px] px-2.5 py-2 -mx-2.5 hover:bg-paper-hover transition-colors cursor-text"
        >
          {value ? (
            <p className="text-[13.5px] text-ink whitespace-pre-wrap m-0">{multiline ? preview.replace(/^#{1,6} +/gm, '') : preview}</p>
          ) : (
            <p className="text-[13px] text-muted italic m-0">{placeholder}</p>
          )}
        </button>
      )}
      {long && !editing && (
        <button type="button" aria-expanded={expanded} className="text-xs text-terracotta hover:underline" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Recolher contexto' : 'Ver contexto completo'}
        </button>
      )}
    </div>
  );
}

/**
 * Faixa de 14 dias sem número, marca registrada do Caderno de Bordo.
 */
export function ActivityStrip14d({ values }: { values: number[] }) {
  const days = values.length === 14 ? values : Array.from({ length: 14 }, (_, i) => values[i] ?? 0);
  return (
    <div className="inline-flex items-end gap-[2px] h-3.5" aria-label="Atividade nos últimos 14 dias">
      {days.map((v, i) => (
        <span
          key={i}
          className="w-[4px] rounded-[1px]"
          style={{
            height: v === 0 ? '3px' : `${Math.min(14, 4 + v * 2)}px`,
            backgroundColor: v === 0 ? '#dfe5df' : v >= 4 ? '#315c4c' : '#8fb3a2',
          }}
        />
      ))}
    </div>
  );
}

export function MetricStrip({
  items,
}: {
  items: Array<{ label: string; value: string | number; hint?: string; onClick?: () => void }>;
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      {items.map((it) => {
        const Tag = it.onClick ? 'button' : 'div';
        return (
          <Tag
            key={it.label}
            type={it.onClick ? 'button' : undefined}
            onClick={it.onClick}
            className={cx(
              'text-left rounded-[7px] border border-line bg-card px-3.5 py-2.5 transition-colors',
              it.onClick && 'cursor-pointer hover:bg-paper-hover hover:border-moss/40',
            )}
          >
            <div className="font-editorial text-[22px] leading-tight text-ink tabular-nums">
              {it.value}
            </div>
            <div className="text-[12px] text-ink-quiet mt-0.5">{it.label}</div>
            {it.hint && <div className="text-[11px] text-muted mt-0.5">{it.hint}</div>}
          </Tag>
        );
      })}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-[8px] border border-dashed border-line-input bg-paper px-6 py-8 text-center">
      <h3 className="font-editorial text-[18px] text-ink m-0">{title}</h3>
      <p className="text-[13px] text-ink-quiet max-w-md mx-auto mt-1.5 mb-0">{description}</p>
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function BordoDialog({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/35 backdrop-blur-[1px]" />
        <Dialog.Content className="fixed left-1/2 top-[12%] z-50 w-[min(620px,92vw)] -translate-x-1/2 rounded-[8px] border border-line bg-paper p-5 shadow-[0_12px_40px_rgba(38,49,45,0.25)]">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <Dialog.Title className="font-editorial text-[20px] text-ink m-0">
                {title}
              </Dialog.Title>
              {description && (
                <Dialog.Description className="text-[12.5px] text-ink-quiet mt-0.5">
                  {description}
                </Dialog.Description>
              )}
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="Fechar"
                className="p-1 rounded-[5px] text-ink-quiet hover:text-ink hover:bg-paper-hover cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export { Popover as BordoPopover, Tabs as BordoTabs };
