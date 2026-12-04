import { strings } from './index';
import { fill } from './target-message';

const text = strings.plan;

/** Monday to Sunday for 1 to 7, and "no day" for null. Anything else reads as "no day". */
export function weekdayName(weekday: number | null): string {
  return (weekday !== null && text.weekdays[weekday - 1]) || text.noWeekday;
}

interface BlockSummary {
  weeks: number;
  /** Counted from 0, or null if the block has no deload week. */
  deloadWeek: number | null;
  rirByWeek: readonly string[];
}

/** The lines that describe a block; the deload week is shown counted from 1. */
export function blockLines(block: BlockSummary): { weeks: string; deload: string; rir: string } {
  return {
    weeks: fill(text.weeks, { weeks: block.weeks }),
    deload:
      block.deloadWeek === null ? text.noDeload : fill(text.deload, { week: block.deloadWeek + 1 }),
    rir: fill(text.rir, { rir: block.rirByWeek.join(' · ') }),
  };
}
