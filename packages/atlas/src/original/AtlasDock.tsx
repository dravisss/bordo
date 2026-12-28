import type { ActivityResult } from './types';

import {
  WINDOWS,
  dayString,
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
  const start = activity ? new Date(activity.domain.start) : null;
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
        <div className="a-track">
          <div className="a-bars" aria-hidden="true">
            {ready &&
              activity!.buckets.map((b) => {
                const weekStart = new Date(b.start).getTime();
                const clippedStart = Math.max(start!.getTime(), weekStart);
                const left = (clippedStart - start!.getTime()) / span;
                const width = Math.max(
                  0,
                  (Math.min(end!.getTime(), weekStart + WEEK) - clippedStart) / span,
                );
                const h = Math.max(2, (b.count / max) * 32);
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
                    {b.mine > 0 && <b style={{ height: Math.max(3, (b.mine / max) * 32) }} />}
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
          <span>janela</span>
          {WINDOWS.map((w, i) => (
            <button key={w.label} aria-pressed={i === win} onClick={() => onWin(i)}>
              {w.label}
            </button>
          ))}
        </div>
        <div className="a-when">
          {label}
          <small>{at ? (approximate ? 'histórico aproximado' : 'histórico') : 'agora'}</small>
        </div>
      </div>
      {activity && (
        <p className="a-coverage">
          {activity.coverage.observed_from
            ? `Observações desde ${shortDay(dayString(new Date(activity.coverage.observed_from)))}. `
            : ''}
          {activity.coverage.registered_from
            ? `Bordo desde ${shortDay(dayString(new Date(activity.coverage.registered_from)))}. `
            : ''}
          Histórico parcial: períodos sem registros não comprovam inatividade.
        </p>
      )}
    </div>
  );
}
