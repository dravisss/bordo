/** Backfill curado e idempotente; sem --apply apenas resolve e apresenta os registros. */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';

interface Note {
  project: string;
  observed_at: string;
  source_reference: string;
  source_line: number;
  evidence: string;
  text: string;
}
const manifest = JSON.parse(
  await readFile(
    fileURLToPath(
      new URL('../../../docs/computer-history-backfill-2026-10-05.json', import.meta.url),
    ),
    'utf8',
  ),
) as {
  source: string;
  source_kind: string;
  notes: Note[];
};
const pool = new Pool({
  host: process.env.BORDO_PG_HOST ?? '127.0.0.1',
  port: Number(process.env.BORDO_PG_PORT ?? '55490'),
  user: process.env.BORDO_PG_USER ?? 'bordo',
  password: process.env.BORDO_PG_PASSWORD,
  database: process.env.BORDO_PG_DB ?? 'bordo',
});
const client = await pool.connect();
try {
  await client.query('BEGIN');
  await client.query("SELECT pg_advisory_xact_lock(hashtext('bordo-computer-history-backfill'))");
  let inserted = 0;
  let existing = 0;
  for (const note of manifest.notes) {
    const { rows } = await client.query<{ id: string }>('SELECT id FROM projects WHERE name = $1', [
      note.project,
    ]);
    if (rows.length !== 1) throw new Error(`Match ambíguo ou ausente: ${note.project}`);
    const key = `computer-history-index:${note.source_reference}:${rows[0]!.id}`;
    const found = await client.query("SELECT id FROM events WHERE metadata->>'import_key' = $1", [
      key,
    ]);
    if (found.rows.length) {
      existing++;
      continue;
    }
    if (!Number.isFinite(Date.parse(note.observed_at)))
      throw new Error('Data de observação inválida');
    const metadata = {
      observed_at: note.observed_at,
      observed_date: new Date(note.observed_at).toLocaleDateString('en-CA', {
        timeZone: 'America/Sao_Paulo',
      }),
      observation_precision: '6h_window',
      source: `${manifest.source}:${note.source_line}`,
      source_reference: note.source_reference,
      source_kind: manifest.source_kind,
      original_available: false,
      evidence: note.evidence,
      import_key: key,
      import_batch: 'computer-history-2026-10-05',
    };
    if (process.argv.includes('--apply')) {
      await client.query(
        `INSERT INTO events (project_id, type, text, origin, agent, host, metadata)
        VALUES ($1, 'historical.note', $2, 'cli', 'codex', 'mac', $3)`,
        [rows[0]!.id, note.text, metadata],
      );
    }
    inserted++;
    console.log(`${note.observed_at} · ${note.project}`);
  }
  await client.query(process.argv.includes('--apply') ? 'COMMIT' : 'ROLLBACK');
  console.log(
    JSON.stringify({
      mode: process.argv.includes('--apply') ? 'applied' : 'preview',
      inserted,
      existing,
    }),
  );
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  client.release();
  await pool.end();
}
