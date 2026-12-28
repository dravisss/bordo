import React from 'react';
import { expect, it, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { InlineEdit } from '@bordo/ui';
import { useBordoStore } from '../src/store/useBordoStore';
import { SEED_DATASET } from '../src/data/seedDataset';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('preserva o rascunho recusado pela API', async () => {
  render(<InlineEdit label="Contexto" placeholder="Editar" value="Anterior" multiline onSave={async () => false} />);
  fireEvent.click(screen.getByText('Anterior'));
  fireEvent.change(screen.getByRole('textbox'), {target:{value:'Rascunho'}});
  fireEvent.click(screen.getByText('Salvar'));
  await waitFor(() => expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(false));
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('Rascunho');
});

it('envia somente o campo editado e só aceita o valor confirmado pela API', async () => {
  const dataset = structuredClone(SEED_DATASET);
  const p = dataset.projects[0]!;
  p.apiId = 'api-id';
  useBordoStore.setState({dataset, triggerRefreshIndex: vi.fn(), notify:vi.fn()});
  const postMessage = vi.fn(({token,id,input}) => {
    window.__bordoNativeResolve?.(token, {ok:true,result:{id,...input}});
  });
  vi.stubGlobal('webkit',{messageHandlers:{bordo:{postMessage}}});
  const edit = useBordoStore.getState().updateProjectField;
  expect(await edit(p.id,'context','Atual')).toBe(true);
  expect(await edit(p.id,'nextStep','Retomar')).toBe(true);
  expect(postMessage.mock.calls.map(([r]) => r.input)).toEqual([{description:'Atual'},{metadata:{next_step:'Retomar'}}]);
  postMessage.mockImplementation(({token,id}) => window.__bordoNativeResolve?.(token,{ok:true,result:{id,description:'divergente'}}));
  expect(await edit(p.id,'context','Outro')).toBe(false);
  expect(useBordoStore.getState().dataset.projects[0]?.context).toBe('Atual');
});
