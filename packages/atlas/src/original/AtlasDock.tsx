import { useState } from 'react';
import { Info } from 'lucide-react';
import { BordoPopover } from '@bordo/ui';
import type { ActivityResult } from './types';

import {
  WINDOWS,
  dayString,
  inicioDenso,
  parseDay,
  atToSlider,
  brushSpan,
  monthTicks,
  shortDay,
  sliderToAt,
} from './time';

interface Props {
  activity: ActivityResult | null;
  at: string | null;
  win: number;
  playing: boolean;
  approximate: boolean;
  onAt: (at: string | null) => void;
  onWin: (index: number) => void;
  onPlay: () => void;
}

const WEEK = 7 * 86_400_000;

/** Timeline acoplada ao mapa: histograma de registros por semana, cursor, janela de mudança e playback. */
export function AtlasDock({ activity, at, win, playing, approximate, onAt, onWin, onPlay }: Props) {
  const [tudo, setTudo] = useState(false);
  const comeco = activity ? new Date(activity.domain.start) : null;
  const denso = activity ? inicioDenso(activity) : null;
  // o eixo começa onde os registros ficam frequentes; o começo todo segue a um clique
  const inteiro = tudo || (!!at && !!denso && parseDay(at)! < denso);
  const start = inteiro ? comeco : denso;
  const end = activity ? new Date(activity.domain.end) : null;
  const span = start && end ? end.getTime() - start.getTime() : 0;
  const ready = Boolean(activity && start && end && span > 0);
  const pos = ready ? atToSlider(at, start!, end!) : 1;
  const max = Math.max(1, ...(activity?.buckets.map((b) => b.count) ?? [1]));
  const brush = ready ? brushSpan(WINDOWS[win] ?? WINDOWS[0]!, start!, end!) : 0;
  const label = at ? `${shortDay(at)}` : 'Hoje';

  return (
    <div className="a-timeline">
      <div className="a-dock">
        <button
          className="a-play"
          onClick={onPlay}
          disabled={!ready}
          aria-label={playing ? 'Pausar' : 'Reproduzir o histórico'}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d={playing ? 'M2 1h3v10H2zM7 1h3v10H7z' : 'M2 1l9 5-9 5z'} fill="currentColor" />
          </svg>
        </button>
        {denso && comeco && denso > comeco && (
          <button
            type="button"
            className="a-desde"
            aria-pressed={inteiro}
            title={
              inteiro ? 'Mostrar só o período com registros frequentes' : 'Mostrar desde o primeiro registro'
            }
            onClick={() => {
              if (inteiro && at && parseDay(at)! < denso) onAt(null);
              setTudo(!inteiro);
            }}
          >
            {inteiro ? 'Só o recente' : 'Desde o início'}
          </button>
        )}
        <div className="a-track">
          <div className="a-bars" aria-hidden="true">
            {ready &&
              activity!.buckets
                .filter((b) => new Date(b.start).getTime() + WEEK > start!.getTime())
                .map((b) => {
                  const weekStart = new Date(b.start).getTime();
                  const clippedStart = Math.max(start!.getTime(), weekStart);
                  const left = (clippedStart - start!.getTime()) / span;
                  const width = Math.max(
                    0,
                    (Math.min(end!.getTime(), weekStart + WEEK) - clippedStart) / span,
                  );
                  const h = b.count ? Math.max(2, Math.sqrt(b.count / max) * 22) : 0;
                  return (
                    <i
                      key={b.start}
                      className={left <= pos ? 'on' : ''}
                      style={{
                        left: `${left * 100}%`,
                        width: `calc(${width * 100}% - 2px)`,
                        height: h,
                      }}
                      title={`${b.count} registros na semana de ${shortDay(b.start.slice(0, 10))}`}
                    >
                      {b.mine > 0 && <b style={{ height: Math.max(3, Math.sqrt(b.mine / max) * 22) }} />}
                    </i>
                  );
                })}
          </div>
          {ready && (
            <div
              className="a-brush"
              style={{
                left: `${Math.max(0, pos - brush) * 100}%`,
                width: `${Math.min(pos, brush) * 100}%`,
              }}
              aria-hidden="true"
            />
          )}
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(pos * 1000)}
            disabled={!ready}
            aria-label="Posição no tempo"
            // o controle cobre as barras: é ele que diz o total da semana sob o mouse
            onMouseMove={(e) => {
              if (!ready) return;
              const r = e.currentTarget.getBoundingClientRect();
              const t = start!.getTime() + ((e.clientX - r.left) / r.width) * span;
              const b = activity!.buckets.find((x) => {
                const i = new Date(x.start).getTime();
                return i <= t && t < i + WEEK;
              });
              e.currentTarget.title = b
                ? `${b.count} registros na semana de ${shortDay(b.start.slice(0, 10))}`
                : 'Sem registros';
            }}
            aria-valuetext={at ? `Estado em ${shortDay(at)}` : 'Hoje'}
            onChange={(e) => ready && onAt(sliderToAt(Number(e.target.value) / 1000, start!, end!))}
          />
          <div className="a-ticks" aria-hidden="true">
            {ready &&
              monthTicks(start!, end!).map((t) => (
                <span key={`${t.label}${t.pos}`} style={{ left: `${t.pos * 100}%` }}>
                  {t.label}
                </span>
              ))}
          </div>
        </div>
        <div className="a-win" role="group" aria-label="Janela de mudança">
          <span title="O que conta como novo, e a faixa marcada na linha do tempo">novidade</span>
          {WINDOWS.map((w, i) => (
            <button key={w.label} aria-pressed={i === win} onClick={() => onWin(i)}>
              {w.label}
            </button>
          ))}
        </div>
        <div className="a-when">
          {label}
          {at && <small>{approximate ? 'histórico aproximado' : 'histórico'}</small>}
        </div>
        {activity && (
          <BordoPopover.Root>
            <BordoPopover.Trigger asChild>
              <button
                type="button"
                className="a-info"
                aria-label="Sobre o histórico"
                title="Sobre o histórico"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            </BordoPopover.Trigger>
            <BordoPopover.Portal>
              <BordoPopover.Content
                side="top"
                align="end"
                sideOffset={8}
                className="z-50 w-[280px] rounded-[8px] border border-line bg-card p-3 text-[12.5px] text-ink-soft"
              >
                <p className="m-0">
                  {activity.coverage.observed_from
                    ? `Observações desde ${shortDay(dayString(new Date(activity.coverage.observed_from)))}. `
                    : ''}
                  {activity.coverage.registered_from
                    ? `Bordo desde ${shortDay(dayString(new Date(activity.coverage.registered_from)))}. `
                    : ''}
                  Histórico parcial: períodos sem registros não comprovam inatividade.
                </p>
                <p className="m-0 mt-2">
                  Cada barra é uma semana. A altura cresce mais devagar que o número; passe o mouse para ver o
                  total.
                </p>
              </BordoPopover.Content>
            </BordoPopover.Portal>
          </BordoPopover.Root>
        )}
      </div>
    </div>
  );
}
