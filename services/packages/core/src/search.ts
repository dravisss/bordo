/** Busca textual (FTS `simple` + trigram + substring), sem embeddings. */

import { escapeLike } from './db';
import type { Db } from './db';
import { mapSearch } from './rows';
import type { SearchRow } from './rows';
import { SEARCH_TYPES } from './types';
import type { SearchResult, SearchType } from './types';

/**
 * Parâmetros: $1 termo cru (igualdade/similaridade/FTS), $2 limite, $3 tipos,
 * $4 padrão `ILIKE` já com `%`/`_`/`\` escapados, $5 incluir arquivados.
 * Os índices trigram/FTS da migration 0005/0006 cobrem `name`, `description` e `text`.
 */
export const SEARCH_SQL = `
  SELECT type, id, title, snippet, score, sort_ts
  FROM (
    SELECT 'project' AS type, id, name AS title,
           left(coalesce(nullif(subtitle, ''), nullif(description, ''), name), 240) AS snippet,
           (
             CASE
               WHEN lower(name) = lower($1) THEN 1.0
               ELSE GREATEST(
                 similarity(name, $1),
                 coalesce(ts_rank(to_tsvector('simple', name || ' ' || coalesce(description, '')), plainto_tsquery('simple', $1)), 0)
               )
             END
           )::float8 AS score,
           updated_at AS sort_ts
    FROM projects
    WHERE ($5::boolean OR archived_at IS NULL)
      AND (
           lower(name) = lower($1)
        OR name ILIKE $4
        OR coalesce(description, '') ILIKE $4
        OR coalesce(subtitle, '') ILIKE $4
        OR to_tsvector('simple', name || ' ' || coalesce(description, '')) @@ plainto_tsquery('simple', $1)
        OR similarity(name, $1) > 0.2
      )

    UNION ALL

    SELECT 'task' AS type, id, title,
           left(coalesce(nullif(description, ''), title), 240) AS snippet,
           (
             CASE
               WHEN lower(title) = lower($1) THEN 1.0
               ELSE GREATEST(
                 similarity(title, $1),
                 coalesce(ts_rank(to_tsvector('simple', title || ' ' || coalesce(description, '')), plainto_tsquery('simple', $1)), 0)
               )
             END
           )::float8 AS score,
           updated_at AS sort_ts
    FROM tasks
    WHERE ($5::boolean OR archived_at IS NULL)
      AND (
           lower(title) = lower($1)
        OR title ILIKE $4
        OR coalesce(description, '') ILIKE $4
        OR to_tsvector('simple', title || ' ' || coalesce(description, '')) @@ plainto_tsquery('simple', $1)
        OR similarity(title, $1) > 0.2
      )

    UNION ALL

    SELECT 'event' AS type, id, text AS title,
           left(text, 240) AS snippet,
           (
             CASE
               WHEN lower(text) = lower($1) THEN 1.0
               ELSE GREATEST(
                 similarity(text, $1),
                 coalesce(ts_rank(to_tsvector('simple', text), plainto_tsquery('simple', $1)), 0)
               )
             END
           )::float8 AS score,
           created_at AS sort_ts
    FROM events
    WHERE lower(text) = lower($1)
       OR text ILIKE $4
       OR to_tsvector('simple', text) @@ plainto_tsquery('simple', $1)
       OR similarity(text, $1) > 0.2
  ) results
  WHERE type = ANY($3::text[])
  ORDER BY score DESC, sort_ts DESC
  LIMIT $2
`;

export async function search(
  db: Db,
  query: string,
  opts: { types?: SearchType[]; limit?: number; include_archived?: boolean } = {},
): Promise<SearchResult> {
  const q = query.trim();
  if (q === '') return { query: q, results: [] };
  const limit = opts.limit ?? 20;
  const types = opts.types && opts.types.length > 0 ? opts.types : [...SEARCH_TYPES];
  const { rows } = await db.pool.query<SearchRow>(SEARCH_SQL, [
    q,
    limit,
    types,
    `%${escapeLike(q)}%`,
    opts.include_archived ?? false,
  ]);
  return { query: q, results: rows.map(mapSearch) };
}
