import assert from 'node:assert/strict';
import test from 'node:test';
import { journalFrom, startOfDayInZone } from './range';

test('início do dia em GMT-3 após as 21h locais não avança para o dia seguinte', () => {
  // 2026-09-29T00:30Z = 2026-09-28 21:30 em São Paulo (GMT-3)
  const now = new Date('2026-09-29T00:30:00Z');
  assert.equal(
    startOfDayInZone(now, 'America/Sao_Paulo').toISOString(),
    '2026-09-28T03:00:00.000Z',
  );
  assert.equal(
    journalFrom('today', now, 'America/Sao_Paulo').toISOString(),
    '2026-09-28T03:00:00.000Z',
  );
});

test('semana = 7 dias corridos incluindo hoje', () => {
  const now = new Date('2026-09-29T00:30:00Z');
  assert.equal(
    journalFrom('week', now, 'America/Sao_Paulo').toISOString(),
    '2026-09-22T03:00:00.000Z',
  );
});

test('UTC e fusos positivos', () => {
  const now = new Date('2026-09-28T23:30:00Z');
  assert.equal(startOfDayInZone(now, 'UTC').toISOString(), '2026-09-28T00:00:00.000Z');
  // Tóquio (GMT+9): já é 29/09 08:30 → começo do dia = 28/09T15:00Z
  assert.equal(startOfDayInZone(now, 'Asia/Tokyo').toISOString(), '2026-09-28T15:00:00.000Z');
});

test('troca de horário de verão (Nova York, 2026-11-01)', () => {
  const now = new Date('2026-11-01T18:00:00Z'); // já em EST
  // meia-noite local ainda estava em EDT (UTC-4) → 04:00Z
  assert.equal(startOfDayInZone(now, 'America/New_York').toISOString(), '2026-11-01T04:00:00.000Z');
});
