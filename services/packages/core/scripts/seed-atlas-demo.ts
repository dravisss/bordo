/**
 * Popula um banco de DESENVOLVIMENTO com dados de exemplo para o Atlas (projetos, tarefas, diário,
 * relações, constelações), com datas retroativas para que histórico, atividade e sinais apareçam.
 *
 * Segurança: recusa rodar se o banco não terminar em `_atlas_dev`. Cria o banco se não existir.
 * Uso: BORDO_PG_DB=bordo_atlas_dev pnpm --filter @bordo/core exec tsx scripts/seed-atlas-demo.ts
 */

import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';

import { createCore, migrate } from '../src/index';

const PG = {
  host: process.env.BORDO_PG_HOST ?? 'localhost',
  port: Number(process.env.BORDO_PG_PORT ?? '5433'),
  user: process.env.BORDO_PG_USER ?? 'bordo',
  password: process.env.BORDO_PG_PASSWORD ?? 'bordo',
};
const DB = process.env.BORDO_PG_DB ?? '';
if (!DB.endsWith('_atlas_dev')) {
  console.error(
    `Recusado: BORDO_PG_DB="${DB}" não termina em _atlas_dev (proteção contra seed em banco real).`,
  );
  process.exit(1);
}

const T_NOW = 6.07; // "hoje", em meses desde 1º de abril (mesma escala do mockup)
const MS_MONTH = 30.4 * 86_400_000;
const at = (t: number): Date => new Date(Date.now() - (T_NOW - t) * MS_MONTH);
const day = (t: number): string => at(t).toISOString().slice(0, 10);

const CC = { origin: 'mcp', agent: 'claude-code', host: 'mac' };
const CX = { origin: 'cli', agent: 'codex', host: 'mac' };
const HM = { origin: 'cli', agent: 'hermes', host: 'vps' };
const WEB = { origin: 'web', agent: 'ravi-web', host: 'mac' };

type P = [
  string,
  string,
  string,
  string,
  string,
  string,
  string[],
  Record<string, unknown>,
  number,
  number | null,
  number | null,
];
// key, nome, subtítulo, descrição, status, categoria, tags, metadata, criado, concluído, pausado
const PROJECTS: P[] = [
  [
    'bordo',
    'Bordo',
    'Dar memória operacional compartilhada aos agentes.',
    'Caderno de bordo agent-first: API, CLI, MCP e SPA sobre PostgreSQL.\nSituação: MCP em implementação; contrato de autenticação ainda indefinido e travando o resto.',
    'active',
    'Infra',
    ['agentes-ia', 'memória', 'mcp'],
    { repo: 'github.com/raviresck/bordo' },
    2.2,
    null,
    null,
  ],
  [
    'orgagents',
    'OrgAgents',
    'Pesquisar organizações operadas com agentes de IA.',
    'Origem conceitual do Bordo. Reúne leituras e experimentos sobre autonomia de agentes em organizações.',
    'active',
    'Pesquisa',
    ['agentes-ia', 'autogestão', 'pesquisa'],
    {},
    0.2,
    null,
    null,
  ],
  [
    'hermes',
    'Hermes (agente)',
    'Conectar um agente pessoal ao Bordo via MCP.',
    'Agente que escreve no Bordo a partir de conversas. Depende do MCP estar pronto.',
    'active',
    'Infra',
    ['agentes-ia', 'automação'],
    { host: 'vps' },
    1.5,
    null,
    null,
  ],
  [
    'obsidian',
    'Migração do Obsidian',
    'Trazer as notas do cofre para o Bordo.',
    'Importação das notas relevantes. Concluída; o cofre segue como arquivo.',
    'completed',
    'Infra',
    ['memória', 'notas'],
    {},
    0.1,
    4.0,
    null,
  ],
  [
    'biblio',
    'Biblioteca de referências',
    'Manter as referências que sustentam as pesquisas.',
    'Papers, livros e links organizados por tema.',
    'active',
    'Pesquisa',
    ['pesquisa', 'memória'],
    {},
    0.8,
    null,
    null,
  ],
  [
    'gaulejac',
    'Leituras de Gaulejac',
    'Entender a gestão como sistema de poder.',
    'Fichamentos da obra de Vincent de Gaulejac sobre gestão e sofrimento no trabalho.',
    'active',
    'Pesquisa',
    ['saúde-mental', 'trabalho', 'pesquisa'],
    {},
    1,
    null,
    null,
  ],
  [
    'severance',
    'Análise de Severance',
    'Usar a série para falar de divisão do eu no trabalho.',
    'Notas por episódio, ligadas ao jogo de saúde mental.',
    'active',
    'Conteúdo',
    ['saúde-mental', 'trabalho', 'cultura'],
    {},
    3.4,
    null,
    null,
  ],
  [
    'fabrica',
    'Fábrica de Burnout',
    'Criar um jogo que torne visível o esgotamento.',
    'Jogo narrativo sobre ciclos de burnout em uma fábrica de software. Nível 3 sem roteiro.',
    'active',
    'Jogos',
    ['jogos', 'saúde-mental', 'trabalho'],
    {},
    3,
    null,
    null,
  ],
  [
    'jsm',
    'Jogo Saúde Mental',
    'Testar mecânicas de cuidado coletivo no trabalho.',
    'Primeiro jogo da série. Aguardando playtest para decidir a segunda versão.',
    'active',
    'Jogos',
    ['jogos', 'saúde-mental', 'trabalho'],
    {},
    2,
    null,
    null,
  ],
  [
    'arcade',
    'Clube Arcade',
    'Reunir pessoas em torno de jogos como laboratório.',
    'Comunidade e encontros. Pausado até a próxima temporada.',
    'paused',
    'Comunidade',
    ['jogos', 'comunidade'],
    {},
    1.2,
    null,
    2.2,
  ],
  [
    'beer',
    'Beer Game 3D',
    'Ensinar pensamento sistêmico com um Beer Game 3D.',
    'Protótipo da fila de pedidos em 3D.',
    'active',
    'Jogos',
    ['jogos', 'aprendizagem'],
    { repo: 'github.com/raviresck/beer3d' },
    4.5,
    null,
    null,
  ],
  [
    'culture',
    'CultureHacking',
    'Intervir em cultura organizacional por meio de práticas.',
    'Oficinas e práticas de cultura. Próxima oficina precisa de material.',
    'active',
    'Consultoria',
    ['autogestão', 'consultoria', 'cultura'],
    { client: 'Unimed' },
    0.4,
    null,
    null,
  ],
  [
    'consult',
    'Consultoria Unimed',
    'Entregar a consultoria de cultura para a Unimed.',
    'Escopo, proposta e acompanhamento.',
    'active',
    'Consultoria',
    ['autogestão', 'consultoria'],
    { client: 'Unimed' },
    0.5,
    null,
    null,
  ],
  [
    'cartog',
    'Cartografia do Possível',
    'Mapear possibilidades de organização do trabalho.',
    'Ideia que virou projeto: cinco perguntas para explorar organizações possíveis.',
    'active',
    'Pesquisa',
    ['autogestão', 'pesquisa'],
    {},
    5.8,
    null,
    null,
  ],
];

// key, projeto|null, título, descrição, status, prazo (t), metadata, criada, iniciada, concluída
type K = [
  string,
  string | null,
  string,
  string,
  'open' | 'doing' | 'completed',
  number | null,
  Record<string, unknown>,
  number,
  number | null,
  number | null,
];
const TASKS: K[] = [
  [
    't_mcp',
    'bordo',
    'Implementar MCP',
    'Expor as ferramentas do Bordo como servidor MCP sobre o SDK.',
    'doing',
    6.2,
    { priority: 'alta' },
    5.5,
    5.5,
    null,
  ],
  [
    't_auth',
    'bordo',
    'Definir contrato de autenticação',
    'Decidir como agentes remotos autenticam: cookie de sessão x token.',
    'open',
    5.9,
    { priority: 'alta', waiting_on: 'decisão do Ravi' },
    5.8,
    null,
    null,
  ],
  [
    't_adr',
    'bordo',
    'ADR: PostgreSQL como source of truth',
    'Registrar a decisão e suas consequências.',
    'completed',
    null,
    {},
    3.1,
    3.1,
    4.2,
  ],
  [
    't_cli',
    'bordo',
    'Revisar parser de argumentos da CLI',
    'Corrigir vazamento de valores de opções.',
    'completed',
    null,
    {},
    5.0,
    5.0,
    5.2,
  ],
  [
    't_pt',
    'jsm',
    'Playtest com 5 pessoas',
    'Marcar e conduzir sessões de playtest.',
    'open',
    null,
    {},
    3.9,
    null,
    null,
  ],
  [
    't_n3',
    'fabrica',
    'Roteiro do nível 3',
    'Escrever o arco do terceiro nível.',
    'open',
    null,
    {},
    4.0,
    null,
    null,
  ],
  [
    't_q',
    'beer',
    'Prototipar fila de pedidos',
    'Implementar a fila e o atraso entre elos.',
    'doing',
    null,
    {},
    4.5,
    4.5,
    null,
  ],
  [
    't_her',
    'hermes',
    'Conectar Hermes ao MCP',
    'Registrar o MCP no agente.',
    'open',
    6.4,
    { url: 'docs/client-onboarding.md' },
    5.7,
    null,
    null,
  ],
  [
    't_cul',
    'culture',
    'Preparar oficina de cultura',
    'Material e roteiro da oficina.',
    'open',
    6.0,
    {},
    5.0,
    null,
    null,
  ],
  [
    't_pro',
    'consult',
    'Enviar proposta à Unimed',
    'Fechar escopo e valores.',
    'completed',
    null,
    {},
    3.2,
    3.2,
    3.6,
  ],
  [
    't_car',
    'cartog',
    'Definir as 5 primeiras perguntas',
    'Perguntas que guiam a cartografia.',
    'doing',
    null,
    {},
    5.8,
    5.9,
    null,
  ],
  ['t_gau', 'gaulejac', 'Fichamento do capítulo 3', '', 'completed', null, {}, 2.5, 2.5, 2.9],
  ['l1', null, 'Renovar domínio', '', 'open', 6.15, {}, 5.7, null, null],
  [
    'l2',
    null,
    'Ler artigo sobre agentes de longa duração',
    '',
    'open',
    null,
    { url: 'anthropic.com' },
    5.9,
    null,
    null,
  ],
  ['l3', null, 'Ligar para o contador', '', 'open', 5.95, {}, 5.0, null, null],
];

// t, projeto, texto, quem
const LOGS: Array<[number, string, string, typeof CC]> = [
  [4.2, 'bordo', 'Decisão: PostgreSQL é a fonte de verdade; grafo e busca são projeções.', CC],
  [4.4, 'jsm', 'Playtest adiado: falta definir quem convidar.', WEB],
  [4.4, 'fabrica', 'Esboço do nível 2 aprovado.', CC],
  [4.6, 'beer', 'Fila de pedidos funcionando em protótipo 2D.', CX],
  [4.8, 'bordo', 'MCP migrado para o SDK oficial.', CC],
  [4.9, 'culture', 'Reunião de alinhamento com a Unimed.', WEB],
  [5.0, 'orgagents', 'Nova leitura sobre agentes e hierarquia incluída.', HM],
  [5.4, 'bordo', 'Script de instalação de skill e MCP para Claude Code, Codex e Hermes.', CC],
  [5.5, 'culture', 'Esboço da próxima oficina.', WEB],
  [5.6, 'bordo', 'MCP: ferramentas de projeto e tarefa expostas.', CC],
  [5.8, 'severance', 'Episódio 4 anotado: "o trabalho como separação do eu".', CC],
  [5.85, 'hermes', 'Hermes lê o Bordo via CLI; falta registrar o MCP.', HM],
  [5.9, 'bordo', 'Direção visual editorial em molduras consolidada.', CC],
  [5.9, 'cartog', 'Primeiras três perguntas rascunhadas.', WEB],
  [6.04, 'bordo', 'Atlas: mockup de cartografia do trabalho em avaliação.', CC],
  [1.6, 'arcade', 'Temporada 0 encerrada.', WEB],
  [2.9, 'gaulejac', 'Capítulo 3 fichado.', WEB],
  [3.6, 'consult', 'Proposta enviada.', WEB],
];

async function main(): Promise<void> {
  const admin = new Pool({ ...PG, database: 'postgres' });
  const has = await admin.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [DB]);
  if (has.rowCount === 0) await admin.query(`CREATE DATABASE ${DB}`);
  await admin.end();

  const pool = new Pool({ ...PG, database: DB });
  await migrate(pool, fileURLToPath(new URL('../../../db/migrations/', import.meta.url)));
  const have = await pool.query(`SELECT count(*)::int AS n FROM projects`);
  if (have.rows[0].n > 0) {
    console.log(
      `Banco ${DB} já tem ${have.rows[0].n} projetos; nada a fazer. (Apague o banco para repopular.)`,
    );
    await pool.end();
    return;
  }
  const core = createCore(pool);
  const pid: Record<string, string> = {};
  const tid: Record<string, string> = {};

  for (const [
    key,
    name,
    subtitle,
    description,
    status,
    category,
    tags,
    metadata,
    created,
    done,
    paused,
  ] of PROJECTS) {
    const p = await core.createProject(
      { name, subtitle, description, category, tags, metadata },
      CC,
    );
    pid[key] = p.id;
    if (status === 'completed') await core.updateProject(p.id, { status: 'completed' }, CC);
    if (status === 'paused') await core.updateProject(p.id, { status: 'paused' }, WEB);
    await pool.query(`UPDATE projects SET created_at = $2, updated_at = $3 WHERE id = $1`, [
      p.id,
      at(created),
      at(done ?? paused ?? created),
    ]);
    await pool.query(
      `UPDATE events SET created_at = $2 WHERE project_id = $1 AND type = 'project.created'`,
      [p.id, at(created)],
    );
    await pool.query(
      `UPDATE events SET created_at = $2 WHERE project_id = $1 AND type IN ('project.completed','project.updated')`,
      [p.id, at(done ?? paused ?? created)],
    );
  }
  for (const [
    key,
    project,
    title,
    description,
    status,
    due,
    metadata,
    created,
    started,
    done,
  ] of TASKS) {
    const t = await core.createTask(
      {
        title,
        description: description || null,
        project_id: project ? pid[project]! : null,
        due_date: due == null ? null : day(due),
        metadata,
        status: status === 'doing' ? 'doing' : 'open',
      },
      CC,
    );
    tid[key] = t.id;
    if (status === 'completed') await core.completeTask(t.id, CC);
    await pool.query(
      `UPDATE tasks SET created_at = $2, updated_at = $3, completed_at = $4 WHERE id = $1`,
      [t.id, at(created), at(done ?? started ?? created), done == null ? null : at(done)],
    );
    await pool.query(
      `UPDATE events SET created_at = $2 WHERE task_id = $1 AND type = 'task.created'`,
      [t.id, at(created)],
    );
    await pool.query(
      `UPDATE events SET created_at = $2 WHERE task_id = $1 AND type = 'task.completed'`,
      [t.id, at(done ?? created)],
    );
  }
  for (const [t, project, text, who] of LOGS) {
    const ev = await core.logEvent({ text, project_id: pid[project]! }, who);
    await pool.query(`UPDATE events SET created_at = $2 WHERE id = $1`, [ev.id, at(t)]);
  }

  // relações declaradas e uma constelação nomeada por tag (as demais ficam derivadas/sugeridas)
  const rel = (a: string, b: string, type: string, evidence: string[]) =>
    core.createRelation(
      {
        source_id: pid[a] ?? tid[a]!,
        target_id: pid[b] ?? tid[b]!,
        relation_type: type,
        metadata: { evidence },
      },
      WEB,
    );
  await rel('bordo', 'orgagents', 'originated_from', [
    '3 decisões no diário',
    'Primeira conversa de desenho em jun',
  ]);
  await rel('fabrica', 'jsm', 'shares_theme', ['Mesmas 3 tags', 'Mecânicas reaproveitadas']);
  await rel('hermes', 'bordo', 'uses', ['Hermes escreve via MCP do Bordo']);
  await rel('cartog', 'orgagents', 'inspired_by', ['2 notas citam OrgAgents']);
  await rel('t_auth', 't_mcp', 'blocks', ['waiting_on: decisão do Ravi']);
  for (const [tag, name] of [
    ['saúde-mental', 'Saúde mental e trabalho'],
    ['jogos', 'Jogos como laboratório'],
    ['agentes-ia', 'Agentes e autonomia'],
    ['memória', 'Memória e conhecimento'],
  ] as const) {
    await core.setConstellation({ tag, name }, WEB);
  }
  console.log(
    `Seed ok em ${DB}: ${PROJECTS.length} projetos, ${TASKS.length} tarefas, ${LOGS.length} registros.`,
  );
  await pool.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
