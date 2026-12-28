-- 0006 — Arquivamento, paginação por cursor e busca em descrições.
-- Aditiva: nenhuma coluna/índice existente é alterado ou removido.

-- Arquivamento lógico (some das listagens por padrão; não altera `status`).
ALTER TABLE projects ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE tasks    ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_projects_archived_at ON projects (archived_at) WHERE archived_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tasks_archived_at    ON tasks (archived_at)    WHERE archived_at IS NOT NULL;

-- Keyset pagination: ORDER BY (timestamp DESC, id DESC).
CREATE INDEX IF NOT EXISTS idx_projects_updated_id ON projects (updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_updated_id    ON tasks    (updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_events_created_id   ON events   (created_at DESC, id DESC);

-- ILIKE em descrição (a expressão do índice é a mesma usada nas consultas).
CREATE INDEX IF NOT EXISTS idx_projects_desc_trgm
    ON projects USING gin ((coalesce(description, '')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_tasks_desc_trgm
    ON tasks USING gin ((coalesce(description, '')) gin_trgm_ops);
