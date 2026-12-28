-- 0008 — Subtítulo do projeto: uma frase com o propósito (para que o projeto existe).
-- Aditiva: coluna opcional, sem default e sem backfill; projetos existentes ficam com NULL até um agente escrevê-lo.
-- Contrato de escrita (título / subtítulo / descrição / detalhes / tarefas): skills/bordo/SKILL.md.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS subtitle text;
