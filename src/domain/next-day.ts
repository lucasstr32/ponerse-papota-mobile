import { compareByDate } from './history';
import type { SessionRecord } from './types';

/**
 * The day to suggest next: the one after the day of the last session, in a circle over
 * `dayIds`. Only sessions of days still in the program count. Without sessions it is the
 * first day; with an empty program, `null`.
 */
export function nextDay(
  dayIds: readonly string[],
  sessions: readonly SessionRecord[],
): string | null {
  const first = dayIds[0];
  if (first === undefined) return null;
  const done = sessions.filter((s) => dayIds.includes(s.dayId)).sort(compareByDate);
  const last = done[done.length - 1];
  if (last === undefined) return first;
  const next = dayIds[(dayIds.indexOf(last.dayId) + 1) % dayIds.length];
  // The `?? first` only satisfies the types: `last.dayId` is in `dayIds`, so the index is valid.
  return next ?? first;
}
