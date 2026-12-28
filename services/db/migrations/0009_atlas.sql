-- 0009 — Atlas: relações declaradas, constelações nomeadas e posições estáveis.
-- Aditiva: só cria tabelas novas; nada existente é alterado ou removido.
--
-- Princípio: o Atlas é uma PROJEÇÃO. Relações derivadas (tags em comum, mesmo cliente, co-atividade)
-- e constelações sugeridas NÃO são gravadas: são calculadas a cada leitura. Só vira linha o que
-- uma pessoa ou um agente declara — ou rejeita, para o sistema não sugerir de novo.

-- Relação entre duas entidades (projeto ou tarefa). A referência é polimórfica e sem FK:
-- a limpeza ao apagar projeto/tarefa é feita no core, como já acontece com o histórico de eventos.
CREATE TABLE IF NOT EXISTS relations (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    source_type   text NOT NULL,
    source_id     uuid NOT NULL,
    target_type   text NOT NULL,
    target_id     uuid NOT NULL,
    relation_type text NOT NULL,
    -- declared: fato afirmado. rejected: sinal derivado que a pessoa descartou.
    state         text NOT NULL DEFAULT 'declared',
    origin        text NOT NULL DEFAULT 'user',
    metadata      jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT relations_source_type_check CHECK (source_type IN ('project', 'task')),
    CONSTRAINT relations_target_type_check CHECK (target_type IN ('project', 'task')),
    CONSTRAINT relations_state_check CHECK (state IN ('declared', 'rejected')),
    CONSTRAINT relations_origin_check CHECK (origin IN ('user', 'agent', 'import')),
    CONSTRAINT relations_no_self CHECK (source_id <> target_id),
    CONSTRAINT relations_unique UNIQUE (source_id, target_id, relation_type)
);
CREATE INDEX IF NOT EXISTS idx_relations_source ON relations (source_id);
CREATE INDEX IF NOT EXISTS idx_relations_target ON relations (target_id);

-- Constelação = tag compartilhada por projetos. Nomear é declarar; sem linha, o sistema só sugere
-- (tag com 3+ projetos). `rejected` esconde a sugestão.
CREATE TABLE IF NOT EXISTS constellations (
    tag        text PRIMARY KEY,
    name       text NOT NULL,
    state      text NOT NULL DEFAULT 'declared',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT constellations_state_check CHECK (state IN ('declared', 'rejected'))
);

-- Posição do projeto no mapa. Gravada na primeira vez que o projeto aparece, para o mapa não
-- se reorganizar a cada carregamento (memória espacial). Some junto com o projeto.
CREATE TABLE IF NOT EXISTS atlas_positions (
    project_id uuid PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
    x          double precision NOT NULL,
    y          double precision NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Última atividade e co-atividade leem eventos por projeto e por data.
CREATE INDEX IF NOT EXISTS idx_events_project_created ON events (project_id, created_at DESC);
