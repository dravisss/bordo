/** Servidor MCP sobre o SDK oficial: lista e executa as tools; o protocolo é do SDK. */

import { BordoClientError } from '@bordo/client';
import type { BordoClient } from '@bordo/client';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

import { createTools } from './tools.js';
import type { Json, Tool } from './tools.js';

export const SERVER_VERSION = '0.1.0';

/** Erro de execução de tool: vira JSON-RPC `error` com o código histórico -32000. */
class ToolError extends Error {
  readonly code = -32000;
}

export function createServer(client: BordoClient | null, local: Tool[] = []): Server {
  const tools = [...(client ? createTools(client) : []), ...local];
  const byName = new Map(tools.map((tool) => [tool.name, tool]));

  const server = new Server(
    { name: 'bordo', version: SERVER_VERSION },
    { capabilities: { tools: { listChanged: false } } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema: inputSchema as { type: 'object' } & Json,
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = byName.get(request.params.name);
    if (!tool) throw new ToolError('Ferramenta não encontrada.');
    try {
      const value = await tool.run((request.params.arguments ?? {}) as Json);
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(value) }],
        structuredContent: value as Json,
      };
    } catch (error) {
      // Sanitizado: só mensagens do client (já tratadas); nada de stack ou detalhes internos.
      throw new ToolError(
        error instanceof BordoClientError
          ? error.message
          : 'Não foi possível executar a ferramenta.',
      );
    }
  });

  return server;
}

/**
 * O SDK descarta linhas ilegíveis do stdio sem responder. O contrato do Bordo (verificado no
 * QA de fechamento) é responder JSON-RPC `-32700` (JSON inválido) ou `-32600` (não é uma
 * mensagem JSON-RPC) e seguir atendendo — sem stack trace e sem derrubar a sessão.
 */
export function replyToUnreadableInput(server: Server, transport: Transport): void {
  server.onerror = (error) => {
    const parse = error instanceof SyntaxError;
    void transport
      .send({
        jsonrpc: '2.0',
        id: null,
        error: parse
          ? { code: -32700, message: 'Parse error' }
          : { code: -32600, message: 'Invalid Request' },
      } as never)
      .catch(() => undefined);
  };
}
