import { compareByDate } from './history';
import type { BlockConfig, BlockWeek, SessionRecord } from './types';

/** Days without training after which the app offers to repeat the week. */
const PAUSE_DAYS = 14;

const MS_PER_DAY = 86_400_000;

/** Reserve target and deload flag of a zero-based week of the block. */
export function blockWeekOf(block: BlockConfig, week: number): BlockWeek {
  return { rir: block.rirByWeek[week] ?? '', deload: week === block.deloadWeek };
}

export interface BlockWeekInput {
  dayIds: readonly string[];
  weeksCount: number;
  /** Only the sessions of the block in progress. */
  sessions: readonly SessionRecord[];
  /** Day and date of the session that is starting. */
  dayId: string;
  date: string;
}

export interface BlockWeekResult {
  /** Zero-based week to save in the session that starts. */
  week: number;
  /**
   * True once the last week is done: every day of it, a day done again in it, or a session in
   * it saved past the end (saved weeks past the end count as the last one). It stays true for
   * anything saved in that week afterwards, a repeat included, and `week` stays on the last one.
   */
  blockComplete: boolean;
  /** The week to repeat after a long pause, or null when no repeat is on offer. */
  repeatWeek: number | null;
}

/** Days of the end of the last week that count as done: a repeated day starts the run over. */
function lastRun(done: readonly DoneSession[], week: number): WeekRun {
  let start = done.length;
  while (start > 0 && done[start - 1]?.week === week) start -= 1;
  const days = new Set<string>();
  let restarted = false;
  const run = done.slice(start);
  for (const { session } of run) {
    if (days.has(session.dayId)) {
      days.clear();
      restarted = true;
    }
    days.add(session.dayId);
  }
  return { days, restarted, pastEnd: run.some((item) => item.pastEnd) };
}

interface WeekRun {
  days: Set<string>;
  /** True when a day was repeated and the run started over. */
  restarted: boolean;
  /** True when a session of the run was saved past the end of the block. */
  pastEnd: boolean;
}

interface DoneSession {
  session: SessionRecord;
  week: number;
  pastEnd: boolean;
}

/** Whole days between the local dates (first 10 characters) of two ISO dates. */
function daysBetween(from: string, to: string): number {
  return (Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / MS_PER_DAY;
}

/**
 * Block week for the session that starts. A saved week past the end counts as the last one.
 * The week moves on when every day of the program is done in the current week, or when the
 * day that starts was already done in it. Once the last week is done (see `blockComplete`)
 * the block stays complete and the week stays on the last one. A repeat is on offer only when
 * the week would move on and the last session is more than 14 days old.
 */
export function blockWeekFor(input: BlockWeekInput): BlockWeekResult {
  const { dayIds, weeksCount, sessions, dayId, date } = input;
  const lastWeek = Math.max(0, weeksCount - 1);
  const done = sessions
    .flatMap((session) =>
      session.blockWeek !== null && dayIds.includes(session.dayId)
        ? [
            {
              session,
              week: Math.min(session.blockWeek.week, lastWeek),
              pastEnd: session.blockWeek.week > lastWeek,
            },
          ]
        : [],
    )
    .sort((a, b) => compareByDate(a.session, b.session));
  const last = done[done.length - 1];
  if (last === undefined) return { week: 0, blockComplete: false, repeatWeek: null };

  const run = lastRun(done, last.week);
  const advances = run.days.has(dayId) || dayIds.every((id) => run.days.has(id));
  const repeatWeek =
    advances && daysBetween(last.session.date, date) > PAUSE_DAYS ? last.week : null;
  // Once the last week is done the block stays complete, whatever is saved in it afterwards.
  const complete = last.week === lastWeek && (advances || run.restarted || run.pastEnd);
  if (complete) return { week: lastWeek, blockComplete: true, repeatWeek };
  return { week: advances ? last.week + 1 : last.week, blockComplete: false, repeatWeek };
}
