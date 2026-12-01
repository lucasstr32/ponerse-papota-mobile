import {
  adjustmentLogs,
  alternatives,
  blocks,
  days,
  entries,
  exercises,
  goals,
  programs,
  sessions,
  setLogs,
  slots,
} from '@/data/schema';

/**
 * The tables a backup holds, parents before children: the order to insert in. Deleting goes the
 * other way, so no row loses its parent before it is gone. `app_meta` is not here: it is not part
 * of the file.
 */
export const TABLES_PARENT_FIRST = [
  exercises,
  alternatives,
  programs,
  blocks,
  days,
  slots,
  goals,
  sessions,
  entries,
  setLogs,
  adjustmentLogs,
] as const;

export const TABLES_CHILD_FIRST = [...TABLES_PARENT_FIRST].reverse();
