# Migrations

Migrations SQL do Bordo, aplicadas em ordem por um migrator leve (sem ORM).

## Arquivos

```text
0001_extensions.sql        CREATE EXTENSION pg_trgm
0002_create_projects.sql   tabela projects (status CHECK, tags text[])
0003_create_tasks.sql      tabela tasks (project_id FK SET NULL, status CHECK)
0004_create_events.sql     tabela events (auditoria de toda mutação)
0005_indexes.sql           B-tree (status/project_id/created_at) + GIN FTS + trigram
0006_archive_pagination_search.sql  archived_at, índices de cursor e busca em descrição
0007_task_project_metadata.sql      metadata jsonb (tasks/projects), tasks.due_date e completed_at
0008_project_subtitle.sql           subtitle (propósito em uma frase) em projects
0009_atlas.sql                      relations, constellations e atlas_positions (Atlas)
```

## Convenção

- Uma migration = uma mudança de schema, irreversível uma vez aplicada em produção.
- Arquivos nomeados com prefixo numérico zero-padded, aplicados em ordem lexicográfica.
- O migrator registra versões aplicadas em `schema_migrations` e roda cada arquivo numa transação própria.

## Aplicar

```bash
pnpm db:migrate
```

Usa as variáveis `BORDO_PG_HOST/PORT/USER/PASSWORD/DB` (padrões iguais aos do
`docker-compose.yml`: host `localhost`, porta `5433`, user/db `bordo`). O Postgres
precisa estar de pé: `docker compose up -d postgres`.

A mesma função (`migrate` em `@bordo/core`) é usada pelos testes de integração para
subir uma base descartável.
