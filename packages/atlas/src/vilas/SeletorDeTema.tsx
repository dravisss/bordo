import React from 'react';
import { BordoPopover, cx } from '@bordo/ui';
import type { Territorio } from './dados';
import { TEMAS, type Tema } from './geografia';
import { HABITATS } from './habitats.js';

const IDS = Object.keys(TEMAS) as Tema[];

/** As cores do próprio cenário: chão, copas e barranco. */
export function Amostra({ tema, grande }: { tema: Tema; grande?: boolean }) {
  const h = HABITATS[tema]!;
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className={cx('shrink-0 rounded-[5px]', grande ? 'w-9 h-9' : 'w-6 h-6')}
    >
      <rect width="24" height="24" fill={h.g} />
      <circle cx="7" cy="10" r="5.4" fill={h.f[0]} />
      <circle cx="16.5" cy="8" r="4.6" fill={h.f[2]} />
      <circle cx="13" cy="14" r="4" fill={h.f[1]} />
      <path d="M0 19.5C6 17.5 16 17.5 24 19.5V24H0Z" fill={h.t} />
    </svg>
  );
}

export function SeletorDeTema({
  territorio: g,
  escolhido,
  usos,
  desligado,
  comNome,
  aoEscolher,
}: {
  territorio: Territorio;
  escolhido: string | null;
  /** Territórios que usam cada tema hoje. */
  usos: Map<string, string[]>;
  desligado: boolean;
  comNome: boolean;
  aoEscolher: (tema: Tema | null) => void;
}) {
  // o atual, depois os que ninguém usa, depois os em uso
  const vez = (t: Tema) => (t === g.tema ? 0 : usos.has(t) ? 2 : 1);
  const ordem = [...IDS].sort((a, b) => vez(a) - vez(b));
  return (
    <BordoPopover.Root>
      <BordoPopover.Trigger asChild>
        <button
          type="button"
          disabled={desligado}
          aria-label={`Trocar tema de ${g.nome}`}
          title={`Tema: ${TEMAS[g.tema]}. Clique para trocar`}
          className={cx(
            'shrink-0 flex items-center gap-2 rounded-[6px] cursor-pointer disabled:cursor-default',
            comNome
              ? 'border border-line-control py-0.5 pl-0.5 pr-2 text-[12.5px] text-ink hover:bg-paper-hover'
              : 'enabled:hover:ring-2 ring-moss/50',
          )}
        >
          <Amostra tema={g.tema} />
          {comNome && 'Trocar tema'}
        </button>
      </BordoPopover.Trigger>
      <BordoPopover.Portal>
        <BordoPopover.Content
          side={comNome ? 'top' : 'bottom'}
          align={comNome ? 'center' : 'start'}
          sideOffset={8}
          collisionPadding={10}
          className="z-50 w-[min(520px,calc(100vw-24px))] rounded-[8px] border border-line bg-card p-3"
        >
          <div className="flex items-center justify-between gap-3 pb-2">
            <span className="min-w-0 truncate text-[13px] font-medium text-ink">Tema de {g.nome}</span>
            <BordoPopover.Close asChild>
              <button
                type="button"
                disabled={!escolhido}
                onClick={() => aoEscolher(null)}
                className="shrink-0 text-[12.5px] text-moss-text enabled:hover:underline underline-offset-2 cursor-pointer disabled:cursor-default disabled:text-ink-quiet"
              >
                {escolhido ? 'Voltar ao automático' : 'Escolhido pelo Bordo'}
              </button>
            </BordoPopover.Close>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1 max-h-[min(380px,60vh)] overflow-auto">
            {ordem.map((t) => {
              const outros = (usos.get(t) ?? []).filter((n) => n !== g.nome);
              return (
                <BordoPopover.Close asChild key={t}>
                  <button
                    type="button"
                    data-tema={t}
                    aria-pressed={g.tema === t}
                    onClick={() => aoEscolher(t)}
                    className="flex items-center gap-2 rounded-[6px] p-1.5 text-left cursor-pointer hover:bg-paper-hover aria-pressed:bg-moss-wash"
                  >
                    <Amostra tema={t} grande />
                    <span className="min-w-0">
                      <span className="block text-[12.5px] text-ink truncate">{TEMAS[t]}</span>
                      <span className="block text-[11px] text-ink-quiet truncate" title={outros.join(', ')}>
                        {g.tema === t ? 'atual' : outros.length ? `em ${outros[0]}` : 'livre'}
                      </span>
                    </span>
                  </button>
                </BordoPopover.Close>
              );
            })}
          </div>
        </BordoPopover.Content>
      </BordoPopover.Portal>
    </BordoPopover.Root>
  );
}
