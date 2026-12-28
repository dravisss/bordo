-- 0004 — Eventos.
-- Registro de auditoria de toda mutação. `type` é obrigatório (doc 09 §3).
-- ON DELETE SET NULL mantém o histórico mesmo se projeto/tarefa forem removidos.
CREATE TABLE IF NOT EXISTS events (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid REFERENCES projects (id) ON DELETE SET NULL,
    task_id    uuid REFERENCES tasks (id) ON DELETE SET NULL,
    type       text NOT NULL,
    text       text NOT NULL,
    origin     text,
    agent      text,
    host       text,
    metadata   jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
