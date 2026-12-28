-- 0003 — Tarefas.
-- Uma tarefa pode existir sem projeto (project_id NULL → tarefa "solta").
-- ON DELETE SET NULL preserva a tarefa caso o projeto seja removido.
CREATE TABLE IF NOT EXISTS tasks (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id  uuid REFERENCES projects (id) ON DELETE SET NULL,
    title       text NOT NULL,
    description text,
    status      text NOT NULL DEFAULT 'open',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT tasks_status_check CHECK (status IN ('open', 'doing', 'completed'))
);
