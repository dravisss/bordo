import React, { useState, useEffect } from 'react';

export const field =
  'min-w-0 max-w-full rounded-[6px] bg-card border border-line-input px-2.5 py-1.5 text-[13px] text-ink';
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
export const localDate = (iso: string) => new Date(iso).toLocaleDateString('pt-BR');
export const stamp = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
export const labelSize = (n?: number) =>
  n == null
    ? ''
    : n < 1024
      ? n + ' B'
      : n < 1048576
        ? Math.round(n / 1024) + ' KB'
        : (n / 1048576).toFixed(1) + ' MB';
export function useSaved<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem('bordo:' + key) ?? 'null') ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('bordo:' + key, JSON.stringify(value));
    } catch {}
  }, [key, value]);
  return [value, set] as const;
}
export function Filter({
  label,
  options,
  value,
  set,
}: {
  label: string;
  options: [string, string][];
  value: string;
  set: (v: string) => void;
}) {
  return (
    <select
      className={field}
      style={{ maxWidth: 'min(100%, 14rem)' }}
      value={value}
      onChange={(e) => set(e.target.value)}
      aria-label={label}
      title={label}
    >
      {options.map(([k, t]) => (
        <option key={k} value={k}>
          {t}
        </option>
      ))}
    </select>
  );
}
export function Sections({ children, detail }: { children: React.ReactNode; detail: React.ReactNode }) {
  return (
    <div className="flex gap-4 flex-wrap items-start min-h-0" style={{ containerType: 'inline-size' }}>
      <style>{`@container (max-width: 710px){.bd-reader{order:-1;position:static!important;max-height:50vh!important;flex-basis:100%!important}}.bd-reader{overflow-wrap:anywhere;scrollbar-gutter:stable}.bd-reader pre{overflow-x:auto;white-space:pre-wrap}.bd-reader img{max-width:100%}`}</style>
      <div className="min-w-0 space-y-2" style={{ flex: '1 1 min(100%,350px)' }}>
        {children}
      </div>
      {detail && (
        <aside
          className="bd-reader min-w-0 sticky top-0 overflow-y-auto"
          style={{ flex: '1 1 min(100%,340px)', maxHeight: 'calc(100vh - 116px)' }}
        >
          {detail}
        </aside>
      )}
    </div>
  );
}
