/** Eventos e diário. */

import { Query, findProject, findTask, insertEventRow, runPage } from './db';
import type { Db } from './db';
import { BordoError } from './errors';
import { mapEvent } from './rows';
import type { EventRow } from './rows';
import type { Event, EventInput, EventType, JournalOptions, OriginContext, Page } from './types';

export async function logEvent(db: Db, input: EventInput, ctx: OriginContext = {}): Promise<Event> {
  const text = input.text.trim();
  if (!text) throw new BordoError('validation_error', 'Event text is required');
  const type = (input.type ?? 'log.created') as EventType;

  return db.withTx(async (client) => {
    if (input.project_id != null && !(await findProject(client, input.project_id))) {
      throw new BordoError('not_found', `Project ${input.project_id} not found`);
    }
    if (input.task_id != null && !(await findTask(client, input.task_id))) {
      throw new BordoError('not_found', `Task ${input.task_id} not found`);
    }
    return insertEventRow(client, {
      project_id: input.project_id ?? null,
      task_id: input.task_id ?? null,
      type,
      text,
      metadata: input.metadata ?? {},
      ctx,
    });
  });
}

export async function journalPage(db: Db, opts: JournalOptions = {}): Promise<Page<Event>> {
  const q = new Query();
  const time = opts.time_basis === 'observed' ? 'event_time' : 'created_at';
  if (opts.from) q.where(`${time} >= ${q.p(opts.from)}`);
  if (opts.to) q.where(`${time} <= ${q.p(opts.to)}`);
  if (opts.project_id !== undefined) {
    if (opts.project_id === null) q.where('project_id IS NULL');
    else q.where(`project_id = ${q.p(opts.project_id)}`);
  }
  if (opts.task_id != null) q.where(`task_id = ${q.p(opts.task_id)}`);
  return runPage<EventRow & { _ts: string }, Event>(
    db.pool,
    'events',
    time,
    q,
    { limit: opts.limit ?? 100, cursor: opts.cursor },
    mapEvent,
  );
}
