/** Data do acontecimento, sem alterar a data de inserção nem inferir datas do texto. */
export const EVENT_TIME_SQL = `CASE
  WHEN type = 'historical.note'
    AND metadata->>'observed_at' ~ '^\\d{4}-\\d{2}-\\d{2}T.*(Z|[+-]\\d{2}:\\d{2})$'
    AND pg_input_is_valid(metadata->>'observed_at', 'timestamp with time zone')
    THEN (metadata->>'observed_at')::timestamptz
  WHEN type = 'historical.note'
    AND metadata->>'observed_date' ~ '^\\d{4}-\\d{2}-\\d{2}$'
    AND pg_input_is_valid(metadata->>'observed_date', 'date')
    THEN ((metadata->>'observed_date')::date + time '12:00') AT TIME ZONE 'America/Sao_Paulo'
  ELSE created_at END`;

export const OBSERVED_EVENTS_SQL = `(SELECT *, ${EVENT_TIME_SQL} AS event_time FROM events) dated_events`;
