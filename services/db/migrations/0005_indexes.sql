-- 0005 — Índices.
-- B-tree para filtros comuns (status, project_id, created_at/updated_at) e
-- GIN para full-text search + trigram (busca textual/fuzzy, sem embeddings).

CREATE INDEX IF NOT EXISTS idx_projects_status      ON projects (status);
CREATE INDEX IF NOT EXISTS idx_projects_created_at  ON projects (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_projects_updated_at  ON projects (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_tasks_status      ON tasks (status);
CREATE INDEX IF NOT EXISTS idx_tasks_project_id  ON tasks (project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_at  ON tasks (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_updated_at  ON tasks (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_events_project_id ON events (project_id);
CREATE INDEX IF NOT EXISTS idx_events_task_id    ON events (task_id);
CREATE INDEX IF NOT EXISTS idx_events_type       ON events (type);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON events (created_at DESC);

-- Full-text search (GIN) — config 'simple' para previsibilidade (sem stemming).
CREATE INDEX IF NOT EXISTS idx_projects_fts
    ON projects USING gin (to_tsvector('simple', name || ' ' || coalesce(description, '')));
CREATE INDEX IF NOT EXISTS idx_tasks_fts
    ON tasks USING gin (to_tsvector('simple', title || ' ' || coalesce(description, '')));
CREATE INDEX IF NOT EXISTS idx_events_fts
    ON events USING gin (to_tsvector('simple', text));

-- Trigram (fuzzy) — requer pg_trgm (0001).
CREATE INDEX IF NOT EXISTS idx_projects_name_trgm ON projects USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_tasks_title_trgm   ON tasks USING gin (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_events_text_trgm   ON events USING gin (text gin_trgm_ops);
