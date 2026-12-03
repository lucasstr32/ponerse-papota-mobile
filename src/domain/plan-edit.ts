import type { BlockConfig, ProgressionMode } from './types';
import { formatWeeks, parseWeeks } from './weeks';

/** The most weeks a block can have. The data layer holds the same number as `MAX_BLOCK_WEEKS`. */
const MAX_WEEKS = 12;

/** The fields of a slot whose change restarts its progression. */
export interface ProgressionFields {
  exerciseId: string;
  mode: ProgressionMode;
  kg: number | null;
  weeks: string;
}

/**
 * Whether saving `after` over `before` restarts the progression of the slot: the exercise, the
 * mode, the starting kg or the weeks (as they would be saved, so spaces and the decimal comma do
 * not count) changed.
 */
export function resetsProgression(before: ProgressionFields, after: ProgressionFields): boolean {
  return (
    before.exerciseId !== after.exerciseId ||
    before.mode !== after.mode ||
    before.kg !== after.kg ||
    formatWeeks(parseWeeks(before.weeks)) !== formatWeeks(parseWeeks(after.weeks))
  );
}

/** A copy of `items` with the element at `from` moved to `to`. Out of bounds throws `RangeError`. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const inside = (i: number) => Number.isInteger(i) && i >= 0 && i < items.length;
  if (!inside(from) || !inside(to)) throw new RangeError('The position is out of bounds');
  const copy = [...items];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item as T);
  return copy;
}

/** The block a new program starts with: 4 weeks, deload in the 4th. */
export const DEFAULT_BLOCK: BlockConfig = {
  weeks: 4,
  deloadWeek: 3,
  rirByWeek: ['3', '2', '1–2', 'control'],
};

/**
 * The block with another number of weeks: the RIR labels that were there stay, new weeks get
 * `fill`, and a deload week that is no longer inside the block becomes null. `weeks` outside
 * [1, 12] throws `RangeError`.
 */
export function resizeBlock(block: BlockConfig, weeks: number, fill = '2'): BlockConfig {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) {
    throw new RangeError('A block has between 1 and 12 weeks');
  }
  return {
    weeks,
    deloadWeek: block.deloadWeek !== null && block.deloadWeek < weeks ? block.deloadWeek : null,
    rirByWeek: Array.from({ length: weeks }, (_, i) => block.rirByWeek[i] ?? fill),
  };
}
