import { expect, it } from 'vitest';
import { mergeCodex } from './codexLive';
import type { ChatRoom } from '@bordo/domain';

it('reconcilia tentativas sem duplicar a pergunta ao receber a resposta depois',()=>{
  const user = {role:'user' as const,text:'oi',createdAt:'2026-01-01T00:00:00Z'};
  const error = {role:'assistant',agent:'Codex',error:'falhou',retry:{session:'s',text:'oi'},text:''};
  const room = {sessions:{Codex:'s'},messages:[user,error,error]} as ChatRoom;
  const first = mergeCodex(room,'s',[user]);
  const rows = [user,{...user,role:'assistant' as const,text:'olá',createdAt:'2026-01-01T00:00:01Z'}];
  const next = mergeCodex(first,'s',rows);
  expect(next.messages.map(m=>m.text)).toEqual(['oi','olá']);
  expect(mergeCodex(next,'s',rows)).toBe(next);
  expect(mergeCodex(room,'other',rows)).toBe(room);
  expect(mergeCodex(room,'s',[{...user,text:'outra'}]).messages).toHaveLength(4);
});
