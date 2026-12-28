import type { ChatMessage, ChatRoom } from '@bordo/domain';

export type ExternalRow = Pick<ChatMessage, 'createdAt' | 'text'> & {role:'assistant'|'user'};

export function mergeCodex(room: ChatRoom, sid: string, rows: ExternalRow[]) {
  if (room.sessions?.Codex !== sid) return room;
  let messages = [...room.messages];
  const seen = new Set(messages.map(m => m.id));
  let changed = false;
  for (const row of rows) {
    const id = 'codex-live-' + sid + '-' + row.createdAt + '-' + row.role;
    if (seen.has(id)) continue;
    seen.add(id);
    changed = true;
    if (row.role === 'user') {
      const last = [...messages].reverse().find(m => m.role === 'user');
      const failed = messages.slice(last ? messages.indexOf(last)+1 : messages.length);
      if (last?.text.trim() === row.text.trim() && failed.length &&
          failed.every(m => m.agent === 'Codex' && m.error && !m.text &&
            m.retry?.session === sid && m.retry.text.trim() === row.text.trim())) {
        messages = messages.slice(0, messages.indexOf(last));
      }
    }
    messages.push({ ...row, id, originSessionId:sid,
      agent:row.role === 'assistant' ? 'Codex' : undefined });
  }
  if (!changed) return room;
  messages.sort((a,b) => Date.parse(a.createdAt)-Date.parse(b.createdAt));
  return {...room, messages, updatedAt:messages.at(-1)!.createdAt};
}
