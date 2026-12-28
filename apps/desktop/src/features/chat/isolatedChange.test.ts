import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as bridge from '../../bridge/client';
import { SEED_DATASET } from '../../data/seedDataset';
import { useBordoStore } from '../../store/useBordoStore';
import { executeIsolatedChange } from './isolatedChange';

const initial = useBordoStore.getInitialState();
const args = { projectId: 'cardus', path: 'index.py', check: { kind: 'pythonSyntax' } };
const proof = { path: args.path, baseHash: 'a'.repeat(64), beforePassed: false };
const input = { ...args, before: 'if True', after: 'if True:', baseHash: proof.baseHash };
const verify = () => executeIsolatedChange({ op: 'verifyChange', args: input });
const candidate = { ...proof, line: 4, candidateHash: 'c'.repeat(64) };

describe('Recibo da cópia isolada · ponte substituída', () => {
  beforeEach(() => {
    useBordoStore.setState({ dataset: structuredClone(SEED_DATASET) });
    vi.spyOn(bridge, 'isNativeHost').mockReturnValue(true);
    vi.spyOn(bridge, 'invokeNative').mockResolvedValue({ ok: true, result: proof });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    useBordoStore.setState(initial, true);
  });
  it('só confirma a worktree após conferir a remoção, o commit e o arquivo', async () => {
    const action = () => executeIsolatedChange({ op: 'verifyChange', args: { ...input, worktree: true } });
    const tree = {
      ...candidate,
      afterPassed: true,
      commit: 'b'.repeat(40),
      isolation: 'worktree',
      files: [args.path],
      cleaned: true,
    };
    for (const delta of [{ commit: 'x' }, { files: ['outro.py'] }, { cleaned: false }]) {
      vi.mocked(bridge.invokeNative).mockResolvedValueOnce({ ok: true, result: { ...tree, ...delta } });
      await expect(action()).rejects.toThrow();
    }
    vi.mocked(bridge.invokeNative).mockResolvedValueOnce({ ok: true, result: tree });
    const receipt = await action();
    expect(receipt).toContain('Worktree temporária removida');
    expect(receipt).toContain('Git bbbbbbbbbb');
  });
  it('preserva o hash e mostra o trecho efetivamente verificado', async () => {
    expect(await executeIsolatedChange({ op: 'reproduce', args })).toContain(proof.baseHash);
    vi.mocked(bridge.invokeNative).mockResolvedValueOnce({
      ok: true,
      result: { ...candidate, afterPassed: true },
    });
    const receipt = await verify();
    expect(receipt).toContain('linha 4');
    expect(receipt).toContain('+ if True:');
    expect(receipt).toContain('Nenhuma mudança aplicada');
  });
  it('devolve falha e mantém a tarefa intacta quando o critério não passa', async () => {
    const tasks = structuredClone(useBordoStore.getState().dataset.tasks);
    vi.mocked(bridge.invokeNative).mockResolvedValueOnce({
      ok: true,
      result: { ...candidate, afterPassed: false },
    });
    await expect(verify()).rejects.toThrow('continuou falhando');
    expect(useBordoStore.getState().dataset.tasks).toEqual(tasks);
    expect(bridge.invokeNative).toHaveBeenCalledTimes(1);
  });
  it('recusa recibo parcial, prova trocada e projeto privado', async () => {
    await expect(verify()).rejects.toThrow('não foi confirmada');
    vi.mocked(bridge.invokeNative).mockResolvedValueOnce({
      ok: true,
      result: { ...candidate, baseHash: 'b'.repeat(64), afterPassed: true },
    });
    await expect(verify()).rejects.toThrow('não foi confirmada');
    useBordoStore.getState().dataset.projects.find((p) => p.id === 'cardus')!.private = true;
    await expect(verify()).rejects.toThrow('autorizado');
    expect(bridge.invokeNative).toHaveBeenCalledTimes(2);
  });
});
