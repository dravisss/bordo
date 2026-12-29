/** O projeto escolhido no mapa: o estado, o próximo passo e a porta da vila. O resto fica a um clique. */
import React from 'react';
import { ArrowUpRight, DoorOpen, Ellipsis, FileText, MessageSquare, Waypoints, X } from 'lucide-react';
import { BordoPopover, Button, cx } from '@bordo/ui';
import { FLUTUA } from './estilo';

export interface AcoesDoProjeto {
  projeto: (id: string) => void;
  conversa: (id: string) => void;
  /** A ficha completa do Atlas, com números, decisões e conexões. */
  ficha: () => void;
  relacionar?: () => void;
}

export function Cartao({
  id,
  nome,
  lugar,
  estado,
  passo,
  aoPasso,
  aoEntrar,
  aoFechar,
  acoes,
  mudar,
  largo,
}: {
  id: string;
  nome: string;
  /** Tamanho da vila, território e de onde veio o território. */
  lugar: string;
  estado: { marca?: React.ReactNode; texto: string; alerta?: boolean };
  passo?: { rotulo: string; texto: string; lado?: string };
  aoPasso?: () => void;
  aoEntrar?: () => void;
  aoFechar: () => void;
  acoes?: AcoesDoProjeto;
  /** Botão de mudar de território, com a lista de destinos. */
  mudar?: React.ReactNode;
  largo: boolean;
}) {
  const linha =
    'flex w-full items-center gap-2 rounded-[5px] px-2 py-1.5 text-left text-[13px] text-ink cursor-pointer hover:bg-paper-hover';
  return (
    <section
      data-vilas-painel
      data-cartao={id}
      aria-label={nome}
      className={cx(
        FLUTUA,
        'absolute z-10 p-4',
        largo ? 'right-3 top-[60px] w-[300px]' : 'inset-x-3 bottom-[60px]',
      )}
    >
      <div className="flex items-start gap-2">
        <h2 className="m-0 min-w-0 flex-1 font-editorial text-[20px] leading-tight text-ink [overflow-wrap:anywhere]">
          {nome}
        </h2>
        <button
          type="button"
          aria-label="Fechar cartão"
          onClick={aoFechar}
          className="-mr-1 -mt-0.5 rounded-[4px] p-1 text-ink-quiet hover:bg-paper-hover hover:text-ink cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <p className="m-0 mt-0.5 text-[12px] text-ink-quiet">{lugar}</p>
      <p
        className={cx(
          'm-0 mt-3 flex items-center gap-2 text-[13px]',
          estado.alerta ? 'text-danger' : 'text-ink',
        )}
      >
        {estado.marca}
        <span className="min-w-0">{estado.texto}</span>
      </p>
      {passo && (
        <div className="mt-3">
          <div className="text-[11.5px] text-ink-quiet">{passo.rotulo}</div>
          {aoPasso ? (
            <button
              type="button"
              onClick={aoPasso}
              className="mt-0.5 line-clamp-3 w-full text-left text-[13.5px] leading-snug text-ink cursor-pointer hover:underline underline-offset-2"
            >
              {passo.texto}
            </button>
          ) : (
            <p className="m-0 mt-0.5 line-clamp-3 text-[13.5px] leading-snug text-ink">{passo.texto}</p>
          )}
          {passo.lado && <div className="mt-0.5 text-[12px] text-ink-quiet">{passo.lado}</div>}
        </div>
      )}
      <div className="mt-4 flex items-center gap-1.5">
        {aoEntrar && (
          <Button
            size="sm"
            variant="primary"
            data-entrar={id}
            onClick={aoEntrar}
            className="flex-1 justify-center"
          >
            <DoorOpen className="w-3.5 h-3.5" />
            Entrar na vila
          </Button>
        )}
        {acoes && (
          <BordoPopover.Root>
            <BordoPopover.Trigger asChild>
              <Button size="sm" aria-label="Mais ações" title="Mais ações">
                <Ellipsis className="w-4 h-4" />
              </Button>
            </BordoPopover.Trigger>
            <BordoPopover.Portal>
              <BordoPopover.Content
                align="end"
                sideOffset={6}
                className="z-50 w-[230px] rounded-[8px] border border-line bg-card p-1.5"
              >
                <BordoPopover.Close asChild>
                  <button type="button" className={linha} onClick={() => acoes.projeto(id)}>
                    <ArrowUpRight className="w-3.5 h-3.5" /> Abrir projeto
                  </button>
                </BordoPopover.Close>
                <BordoPopover.Close asChild>
                  <button type="button" className={linha} onClick={() => acoes.conversa(id)}>
                    <MessageSquare className="w-3.5 h-3.5" /> Conversar sobre o projeto
                  </button>
                </BordoPopover.Close>
                <BordoPopover.Close asChild>
                  <button type="button" className={linha} onClick={acoes.ficha}>
                    <FileText className="w-3.5 h-3.5" /> Ficha completa
                  </button>
                </BordoPopover.Close>
                {acoes.relacionar && (
                  <BordoPopover.Close asChild>
                    <button type="button" className={linha} onClick={acoes.relacionar}>
                      <Waypoints className="w-3.5 h-3.5" /> Relacionar a outro item
                    </button>
                  </BordoPopover.Close>
                )}
              </BordoPopover.Content>
            </BordoPopover.Portal>
          </BordoPopover.Root>
        )}
      </div>
      {mudar && <div className="mt-1.5">{mudar}</div>}
    </section>
  );
}
