import { eq } from 'drizzle-orm';

import type { AppDatabase } from '@/data/db';
import {
  blockInput,
  PlanEditError,
  parseInput,
  programInput,
  type BlockInput,
} from '@/data/plan/inputs';
import { currentBlock } from '@/data/routine/export';
import { blockRow, programRow } from '@/data/rows';
import { blocks, programs } from '@/data/schema';
import { toLocalIso } from '@/data/time';
import { DEFAULT_BLOCK } from '@/domain/plan-edit';

export interface CreateProgramInput {
  name: string;
  /** The name of the first block; the caller writes it, this layer has no UI text. */
  blockName: string;
}

export interface CreateProgramOptions {
  /** Whether the new program becomes the active one, replacing the previous. */
  activate: boolean;
  now: Date;
  newId: () => string;
}

/**
 * Adds a program with the default block (starting now) and no days. In one transaction. It throws
 * `PlanEditError` `invalid` before writing if a name is not valid.
 */
export function createProgram<R>(
  db: AppDatabase<R>,
  input: CreateProgramInput,
  { activate, now, newId }: CreateProgramOptions,
): { programId: string; blockId: string } {
  const { name } = parseInput(programInput, { name: input.name });
  const block = parseInput(blockInput, { ...DEFAULT_BLOCK, name: input.blockName });
  const at = toLocalIso(now);
  const programId = newId();
  const blockId = newId();
  db.transaction((tx) => {
    if (activate) tx.update(programs).set({ active: false }).where(eq(programs.active, true)).run();
    tx.insert(programs)
      .values(programRow.parse({ id: programId, name, active: activate, createdAt: at }))
      .run();
    tx.insert(blocks)
      .values(
        blockRow.parse({
          id: blockId,
          programId,
          ...block,
          startAt: at,
          endAt: null,
          refOneRm: {},
        }),
      )
      .run();
  });
  return { programId, blockId };
}

function requireProgram<R>(db: AppDatabase<R>, programId: string): void {
  const row = db.select({ id: programs.id }).from(programs).where(eq(programs.id, programId)).get();
  if (row === undefined) throw new PlanEditError('notFound');
}

/** Renames a program. `notFound` if it does not exist, `invalid` if the name is not valid. */
export function renameProgram<R>(db: AppDatabase<R>, programId: string, input: unknown): void {
  const { name } = parseInput(programInput, input);
  db.transaction((tx) => {
    requireProgram(tx, programId);
    tx.update(programs).set({ name }).where(eq(programs.id, programId)).run();
  });
}

/** Makes a program the only active one. `notFound` if it does not exist. */
export function setActiveProgram<R>(db: AppDatabase<R>, programId: string): void {
  db.transaction((tx) => {
    requireProgram(tx, programId);
    tx.update(programs).set({ active: false }).where(eq(programs.active, true)).run();
    tx.update(programs).set({ active: true }).where(eq(programs.id, programId)).run();
  });
}

/**
 * Deletes a program with its blocks, days and slots. The session log is not touched: it holds no
 * link to the plan. `notFound` if it does not exist.
 */
export function deleteProgram<R>(db: AppDatabase<R>, programId: string): void {
  db.transaction((tx) => {
    requireProgram(tx, programId);
    tx.delete(programs).where(eq(programs.id, programId)).run();
  });
}

/**
 * Edits the current block of a program, or adds one starting now if it has none. The block keeps
 * its `startAt`, `endAt` and reference maxes. `notFound` if the program does not exist, `invalid`
 * if the input is not valid.
 */
export function saveBlock<R>(
  db: AppDatabase<R>,
  programId: string,
  input: unknown,
  { now, newId }: { now: Date; newId: () => string },
): { blockId: string } {
  const value: BlockInput = parseInput(blockInput, input);
  return db.transaction((tx) => {
    requireProgram(tx, programId);
    const current = currentBlock(
      tx.select().from(blocks).where(eq(blocks.programId, programId)).all(),
    );
    if (current === undefined) {
      const blockId = newId();
      tx.insert(blocks)
        .values(
          blockRow.parse({
            id: blockId,
            programId,
            ...value,
            startAt: toLocalIso(now),
            endAt: null,
            refOneRm: {},
          }),
        )
        .run();
      return { blockId };
    }
    const next = blockRow.parse({ ...current, ...value });
    tx.update(blocks)
      .set({
        name: next.name,
        weeks: next.weeks,
        deloadWeek: next.deloadWeek,
        rirByWeek: next.rirByWeek,
      })
      .where(eq(blocks.id, current.id))
      .run();
    return { blockId: current.id };
  });
}
