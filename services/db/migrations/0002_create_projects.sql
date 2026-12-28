-- 0002 — Projetos.
-- Categoria e tags são opcionais e classificatórias (nunca estruturais).
-- `status` é restrito por CHECK aos valores canônicos do doc 09 §3.
CREATE TABLE IF NOT EXISTS projects (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name        text NOT NULL,
    description text,
    status      text NOT NULL DEFAULT 'active',
    category    text,
    tags        text[] NOT NULL DEFAULT '{}',
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT projects_status_check CHECK (status IN ('active', 'paused', 'completed'))
);
