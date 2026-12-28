import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import * as bridge from '../../bridge/client';
import { SEED_DATASET } from '../../data/seedDataset';
import { useBordoStore } from '../../store/useBordoStore';
import { executeRoutineAction, HermesScheduler, HermesPanel } from './HermesPanel';

const data = structuredClone(SEED_DATASET);
const p = { ...data.projects[0]!, root: '/isolado', private: false, id: 'rotina-isolada' };
data.projects = [p];
const cmd = (name: string) => executeRoutineAction({ op: 'routine_' + name, args: { projectId: p.id } }, data);
const key = 'bordo:analysis:v1';
const report = {
  routineId: 'hermes-qa',
  fingerprint: 'a1',
  rows: [{ title: 'Avaliar a fila', tool: 'Codex', uid: 't1' }],
};
describe('Rotinas locais · consentimento e recuperação', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    const preferences = useBordoStore.getState().preferences;
    useBordoStore.setState({
      dataset: data,
      assistantBusy: false,
      busyRoomId: null,
      refreshing: false,
      preferences: { ...preferences, hermesAuto: { ...preferences.hermesAuto, paused: false } },
    });
    vi.spyOn(bridge, 'isNativeHost').mockReturnValue(true);
    vi.spyOn(bridge, 'invokeNative').mockResolvedValue(report);
    render(<HermesScheduler />);
    window.dispatchEvent(new StorageEvent('storage', { key }));
  });
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  it('simula sem agenda nem modelo e recusa ativação com fontes trocadas', async () => {
    expect(await cmd('test')).toContain('simulação local');
    expect(localStorage.getItem(key)).toBeNull();
    await expect(cmd('enable')).rejects.toThrow('prévia');
    expect(await cmd('preview')).toContain('6 chamadas');
    vi.mocked(bridge.invokeNative).mockResolvedValue({ ...report, fingerprint: 'outra' });
    await expect(cmd('enable')).rejects.toThrow('prévia');
    expect(localStorage.getItem(key)).toBeNull();
    expect(vi.mocked(bridge.invokeNative).mock.calls.every(([, args]) => args?.action === 'check')).toBe(true);
  });
  it('pausa por projeto, relê a configuração salva e só executa após nova autorização', async () => {
    await cmd('preview');
    expect(await cmd('enable')).toContain('hermes-qa');
    await cmd('pause');
    expect(JSON.parse(localStorage.getItem(key)!).paused[p.id]).toBe(true);
    window.dispatchEvent(new StorageEvent('storage', { key }));
    vi.mocked(bridge.invokeNative).mockClear();
    await act(async () => vi.advanceTimersByTimeAsync(4 * 120000));
    expect(bridge.invokeNative).not.toHaveBeenCalled();
    await expect(cmd('resume')).rejects.toThrow('prévia');
    await cmd('preview');
    expect(await cmd('resume')).toContain('Ativa');
    await act(async () => vi.advanceTimersByTimeAsync(120000));
    expect(bridge.invokeNative).toHaveBeenLastCalledWith(
      'automatico',
      expect.objectContaining({ action: 'run' }),
      140000,
    );
    await cmd('disable');
    expect(JSON.parse(localStorage.getItem(key)!).allowed[p.id]).toBeUndefined();
  });
  it('vincula o horário à prévia, persiste durante a pausa e não reutiliza a agenda removida', async () => {
    const schedule = (name: string, dailyAt: string) =>
      executeRoutineAction({ op: 'routine_' + name, args: { projectId: p.id, dailyAt } }, data);
    await expect(schedule('preview', '24:00')).rejects.toThrow('horário');
    expect(await schedule('preview', '17:30')).toContain('17:30');
    await expect(schedule('enable', '15:00')).rejects.toThrow('prévia');
    await expect(cmd('enable')).rejects.toThrow('prévia');
    expect(await schedule('enable', '17:30')).toContain('17:30');
    await cmd('pause');
    window.dispatchEvent(new StorageEvent('storage', { key }));
    expect(await cmd('preview')).toContain('17:30');
    await cmd('resume');
    await act(async () => vi.advanceTimersByTimeAsync(120000));
    const payload = vi.mocked(bridge.invokeNative).mock.calls.at(-1)?.[1];
    expect(JSON.parse(String(payload?.saved)).automatico).toMatchObject({
      dailyAt: '17:30',
      since: expect.any(Number),
    });
    await cmd('disable');
    expect(JSON.parse(localStorage.getItem(key)!).daily[p.id]).toBeUndefined();
  });
  it('mostra o horário escolhido no painel e deixa a simulação sem efeitos', async () => {
    await act(async () => {
      render(<HermesPanel project={p} />);
    });
    fireEvent.click(screen.getByText('Conferir títulos e configurar análise'));
    fireEvent.change(screen.getByLabelText('Frequência'), { target: { value: 'daily' } });
    fireEvent.change(screen.getByLabelText('Horário local'), { target: { value: '18:45' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Simular sem agendar'));
    });
    expect(screen.getByText(/Apenas simulação local/).textContent).toContain('18:45');
    expect(localStorage.getItem(key)).toBeNull();
    fireEvent.click(screen.getByText('Ativar automático neste projeto'));
    expect(JSON.parse(localStorage.getItem(key)!).daily[p.id].dailyAt).toBe('18:45');
    fireEvent.click(screen.getByText('Desativar automático'));
    expect(JSON.parse(localStorage.getItem(key)!).daily[p.id]).toBeUndefined();
  });
  it('expande a ação longa sem cortar o final do pedido',async()=>{
    const full='Conferir os registros de aprovação. '.repeat(9)+'Guardar a decisão final.';
    vi.mocked(bridge.invokeNative).mockResolvedValue({...report,at:10,fresh:true,result:{sinal:'Aguardando',sources:['t1'],recs:[{tipo:'risco',fonte:1,verbo:'Conferir',acao:full}]}});
    await act(async()=>{render(<HermesPanel project={p}/>);});
    const button=screen.getByText(/Ver ação completa/);
    fireEvent.click(button);
    expect(button.closest('details')?.open).toBe(true);
    expect(screen.getByText(full).textContent).toBe(full);
  });
  it('rejeita o projeto fora do recorte antes de consultar o índice', async () => {
    await expect(
      executeRoutineAction({ op: 'routine_preview', args: { projectId: p.id } }, { ...data, projects: [] }),
    ).rejects.toThrow('privacidade');
    expect(bridge.invokeNative).not.toHaveBeenCalled();
  });
});
