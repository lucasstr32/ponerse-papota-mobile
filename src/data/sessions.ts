import { sql } from 'drizzle-orm';

import { adjustmentLogRow, entryRow, sessionRow, setLogRow } from '@/data/rows';
import { sessions, type adjustmentLogs, type entries, type setLogs } from '@/data/schema';
import type { AdjustmentLog, EngineInfo, EntryRecord, SessionRecord } from '@/domain/types';

type SessionRow = typeof sessions.$inferSelect;
type EntryRow = typeof entries.$inferSelect;
type SetLogRow = typeof setLogs.$inferSelect;
type AdjustmentLogRow = typeof adjustmentLogs.$inferSelect;

/**
 * `ORDER BY` terms that sort sessions like the domain's `compareByDate`: by the instant of
 * `date`, then of `createdAt`, then by `id`.
 *
 * Sorting the text columns is not enough. Dates carry a numeric offset, so the text order is
 * not the time order: `10:00:00.000-03:00` (13:00 UTC) sorts before `12:30:00.000+00:00`
 * (12:30 UTC) as text, yet it is later. `julianday` reads the offset and gives the instant,
 * to the millisecond: different instants never tie and the same instant always does, which
 * is what lets `createdAt` and `id` break the tie as the domain does. It is available in
 * every SQLite and does not use the JSON functions. Ids compare as bytes here and as UTF-16
 * in the domain; they agree for ASCII ids.
 */
export const sessionOrder = [
  sql`julianday(${sessions.date})`,
  sql`julianday(${sessions.createdAt})`,
  sessions.id,
];

function byPositionThenId(
  a: { position: number; id: string },
  b: { position: number; id: string },
) {
  if (a.position !== b.position) return a.position - b.position;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/**
 * Builds the domain record of a session from its rows. Every row is validated, so an invalid
 * one throws. Entries and sets come back in the order of their `position` (then by id, as
 * positions are not unique), whatever order the rows were read in.
 */
export function toSessionRecord(
  session: SessionRow,
  entryRows: readonly EntryRow[],
  setRows: readonly SetLogRow[],
): SessionRecord {
  const parsed = sessionRow.parse(session);
  const parsedEntries = entryRows.map((row) => entryRow.parse(row));
  const parsedSets = setRows.map((row) => setLogRow.parse(row));

  for (const entry of parsedEntries) {
    if (entry.sessionId !== parsed.id) {
      throw new Error(`Entry ${entry.id} belongs to another session`);
    }
  }
  const entryIds = new Set(parsedEntries.map((entry) => entry.id));
  for (const set of parsedSets) {
    if (!entryIds.has(set.entryId)) throw new Error(`Set ${set.id} is without its entry`);
  }

  const records = [...parsedEntries].sort(byPositionThenId).map((entry): EntryRecord => ({
    slotUid: entry.slotUid,
    replacesSlotUid: entry.replacesSlotUid,
    exerciseId: entry.exerciseId,
    sets: parsedSets
      .filter((set) => set.entryId === entry.id)
      .sort(byPositionThenId)
      .map((set) => ({
        type: set.type,
        targetKg: set.targetKg,
        targetReps: set.targetReps,
        kg: set.kg,
        reps: set.reps,
        rir: set.rir,
        done: set.done,
        failed: set.failed,
      })),
  }));

  return {
    id: parsed.id,
    createdAt: parsed.createdAt,
    date: parsed.date,
    dayId: parsed.dayId,
    blockWeek:
      parsed.blockWeek === null || parsed.blockWeekDeload === null
        ? null
        : { week: parsed.blockWeek, deload: parsed.blockWeekDeload },
    entries: records,
  };
}

/** What a set row has beyond the domain `SetRecord`. */
export interface SetDetails {
  id: string;
  isPr: boolean;
  completedAt: string | null;
  videoUri: string | null;
}

/** What an entry row has beyond the domain `EntryRecord`: the snapshot of the exercise. */
export interface EntryDetails {
  id: string;
  exerciseName: string;
  mode: EntryRow['mode'];
  restSeconds: number;
  note: string;
  unit: EntryRow['unit'];
  increment: number;
  engineInfo: EngineInfo;
  sets: SetDetails[];
}

/** What a session row has beyond the domain `SessionRecord`. */
export interface SessionDetails {
  programId: string;
  blockId: string | null;
  dayName: string;
  finished: boolean;
  startAt: string;
  endAt: string | null;
  note: string;
  srpe: number | null;
  entries: EntryDetails[];
}

export interface SessionRows {
  session: SessionRow;
  entries: EntryRow[];
  sets: SetLogRow[];
}

/**
 * The rows to store for a session record: the inverse of `toSessionRecord`. `position` is the
 * index in the record. The details must have one item per entry and per set, or it throws.
 * The rows are validated too.
 */
export function sessionRows(record: SessionRecord, details: SessionDetails): SessionRows {
  if (details.entries.length !== record.entries.length) {
    throw new Error('The details need one item per entry');
  }
  const entryRows: EntryRow[] = [];
  const setRows: SetLogRow[] = [];
  record.entries.forEach((entry, entryIndex) => {
    const detail = details.entries[entryIndex]!;
    if (detail.sets.length !== entry.sets.length) {
      throw new Error(`The details need one item per set of entry ${detail.id}`);
    }
    entryRows.push(
      entryRow.parse({
        id: detail.id,
        sessionId: record.id,
        slotUid: entry.slotUid,
        exerciseId: entry.exerciseId,
        replacesSlotUid: entry.replacesSlotUid,
        exerciseName: detail.exerciseName,
        mode: detail.mode,
        restSeconds: detail.restSeconds,
        note: detail.note,
        unit: detail.unit,
        increment: detail.increment,
        engineInfo: detail.engineInfo,
        position: entryIndex,
      }),
    );
    entry.sets.forEach((set, setIndex) => {
      const setDetail = detail.sets[setIndex]!;
      setRows.push(
        setLogRow.parse({
          id: setDetail.id,
          entryId: detail.id,
          position: setIndex,
          type: set.type,
          targetKg: set.targetKg,
          targetReps: set.targetReps,
          kg: set.kg,
          reps: set.reps,
          rir: set.rir,
          done: set.done,
          failed: set.failed,
          isPr: setDetail.isPr,
          completedAt: setDetail.completedAt,
          videoUri: setDetail.videoUri,
        }),
      );
    });
  });
  const session = sessionRow.parse({
    id: record.id,
    createdAt: record.createdAt,
    date: record.date,
    programId: details.programId,
    blockId: details.blockId,
    blockWeek: record.blockWeek?.week ?? null,
    blockWeekDeload: record.blockWeek?.deload ?? null,
    dayId: record.dayId,
    dayName: details.dayName,
    finished: details.finished,
    startAt: details.startAt,
    endAt: details.endAt,
    note: details.note,
    srpe: details.srpe,
  });
  return { session, entries: entryRows, sets: setRows };
}

/** The domain adjustment of a row; an invalid row throws. */
export function toAdjustmentLog(row: AdjustmentLogRow): AdjustmentLog {
  const parsed = adjustmentLogRow.parse(row);
  return {
    slotUid: parsed.slotUid,
    sessionId: parsed.sessionId,
    rule: parsed.rule,
    offsetBefore: parsed.offsetBefore,
    offsetAfter: parsed.offsetAfter,
    accepted: parsed.accepted,
  };
}

/** The row to store for an adjustment, which also needs its own `id` and a `date`. */
export function adjustmentLogValues(
  log: AdjustmentLog,
  extra: { id: string; date: string },
): AdjustmentLogRow {
  return adjustmentLogRow.parse({ ...log, ...extra });
}
