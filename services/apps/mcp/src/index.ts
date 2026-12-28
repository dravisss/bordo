/** Entrypoint stdio do servidor MCP do Bordo (`node dist/index.js`). */

import { BordoClient, DEFAULT_BASE_URL } from '@bordo/client';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { localKnowledgeTools } from './knowledge.js';
import { createServer, replyToUnreadableInput } from './server.js';

const local =
  process.platform === 'darwin'
    ? localKnowledgeTools(
        process.env.BORDO_KNOWLEDGE_PROJECTS,
        undefined,
        process.env.BORDO_KNOWLEDGE_WRITE === '1',
      )
    : [];
const client =
  local.length && !process.env.BORDO_TOKEN
    ? null
    : new BordoClient({
        baseUrl: process.env.BORDO_URL ?? DEFAULT_BASE_URL,
        token: process.env.BORDO_TOKEN ?? '',
        origin: 'mcp',
        agent: process.env.BORDO_AGENT ?? 'bordo-mcp',
        host: process.env.BORDO_HOST,
      });

const server = createServer(client, local);
const transport = new StdioServerTransport();
replyToUnreadableInput(server, transport);
await server.connect(transport);
