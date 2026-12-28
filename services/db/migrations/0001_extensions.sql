-- 0001 — Extensões necessárias para busca (Fase 1).
-- pg_trgm fornece similaridade trigramática (fuzzy) usada na resolução de projeto e na busca.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
