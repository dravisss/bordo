/* eslint-disable @typescript-eslint/no-explicit-any */
import { once } from 'node:events';
import { spawn } from 'node:child_process';

const child = spawn(process.execPath, ['dist/index.js'], {
  env: process.env,
  stdio: ['pipe', 'pipe', 'inherit'],
});
let nextId = 1;
let pending = '';
const replies = new Map<number, (value: any) => void>();
child.stdout.setEncoding('utf8');
child.stdout.on('data', (chunk: string) => {
  pending += chunk;
  for (;;) {
    const end = pending.indexOf('\n');
    if (end < 0) break;
    const line = pending.slice(0, end);
    pending = pending.slice(end + 1);
    const message = JSON.parse(line) as { id: number };
    replies.get(message.id)?.(message);
    replies.delete(message.id);
  }
});
function call(method: string, params: Record<string, unknown> = {}): Promise<any> {
  const id = nextId++;
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((resolve) => replies.set(id, resolve));
}
async function tool(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const response = await call('tools/call', { name, arguments: args });
  if (response.error) throw new Error(response.error.message);
  return JSON.parse(response.result.content[0].text).data;
}
await call('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'smoke', version: '1' },
});
const listed = await call('tools/list');
if (listed.result.tools.length !== 12)
  throw new Error(`expected 12 tools, got ${listed.result.tools.length}`);
const project = await tool('create_project', { name: `MCP smoke ${Date.now()}` });
const projectId = project.id;
const captured = await tool('capture', {
  text: 'MCP smoke capture',
  kind: 'task',
  project_id: projectId,
});
const taskId = captured.task.id;
await tool('search', { query: 'MCP smoke' });
await tool('get_context', { query: 'MCP smoke', max_items: 30 });
await tool('list_projects', {});
await tool('get_project', { project_id: projectId });
const task = await tool('create_task', { title: 'MCP smoke task', project_id: projectId });
await tool('update_task', { task_id: task.id, status: 'doing' });
await tool('update_task', { task_id: task.id, project_id: null });
await tool('complete_task', { task_id: task.id });
await tool('log_event', {
  text: 'MCP smoke event',
  project_id: projectId,
  metadata: { smoke: true },
});
await tool('get_now');
await tool('get_journal', { range: 'today', limit: 100 });
console.log(
  JSON.stringify({
    tools: listed.result.tools.map((entry: { name: string }) => entry.name),
    capturedTask: taskId,
    updatedNullProject: true,
    completed: true,
  }),
);
child.kill();
await once(child, 'close');
