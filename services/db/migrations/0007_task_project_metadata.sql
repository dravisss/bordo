-- 0007 — Metadados livres em tarefas e projetos, prazo e data de conclusão em tarefas.
-- Aditiva: só adiciona colunas com default; nada existente é alterado ou removido.

-- Metadados livres (jsonb), como já existe em `events`. Chaves convencionais estão em skills/bordo/SKILL.md.
ALTER TABLE tasks    ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- Prazo é uma data de calendário (sem fuso): "vence dia 05" vale igual em qualquer fuso.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_date date;

-- Quando a tarefa foi concluída (NULL enquanto aberta/em andamento). Reabrir volta a NULL.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at timestamptz;
UPDATE tasks SET completed_at = updated_at WHERE status = 'completed' AND completed_at IS NULL;

-- Consulta do /now: tarefas pendentes com prazo, ordenadas por data.
CREATE INDEX IF NOT EXISTS idx_tasks_due_date
    ON tasks (due_date)
    WHERE due_date IS NOT NULL AND status <> 'completed' AND archived_at IS NULL;
