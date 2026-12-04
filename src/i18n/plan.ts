import { strings } from './index';
import { fill } from './target-message';

import { PlanEditError, type PlanEditIssue } from '@/data/plan/inputs';
import {
  MAX_LABEL_CHARS,
  MAX_NAME_CHARS,
  MAX_ROUTINE_DAYS,
  MAX_ROUTINE_SLOTS,
} from '@/data/validation';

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

/** What to tell about one thing wrong in an input, to show next to its field. */
export function planIssueText(issue: PlanEditIssue): string {
  const [field, index] = issue.path;
  if (field === 'name') {
    if (issue.code === 'too_small') return text.errors.nameEmpty;
    if (issue.code === 'too_big') return fill(text.errors.nameTooLong, { max: MAX_NAME_CHARS });
  }
  if (field === 'rirByWeek' && typeof index === 'number') {
    if (issue.code === 'too_small') return fill(text.errors.rirEmpty, { n: index + 1 });
    if (issue.code === 'too_big') return fill(text.errors.labelTooLong, { max: MAX_LABEL_CHARS });
  }
  return text.errors.saveFailed;
}

/** What to tell about a failed edit, next to the field it came from. */
export function planErrorText(error: unknown): string {
  if (!(error instanceof PlanEditError)) return text.errors.saveFailed;
  switch (error.code) {
    case 'invalid': {
      const issue = error.issues.find((item) => item.path[0] === 'name');
      return issue ? planIssueText(issue) : text.errors.saveFailed;
    }
    case 'notFound':
      return text.errors.gone;
    case 'tooManyDays':
      return fill(text.errors.tooManyDays, { max: MAX_ROUTINE_DAYS });
    case 'tooManySlots':
      return fill(text.errors.tooManySlots, { max: MAX_ROUTINE_SLOTS });
    case 'exerciseUnavailable':
      return text.errors.saveFailed;
  }
}

/** The name of a copy: "{name} (copia)", cut by characters so that it still fits a name. */
export function copyName(name: string): string {
  const suffix = text.copySuffix;
  const room = MAX_NAME_CHARS - Array.from(suffix).length;
  return `${Array.from(name).slice(0, room).join('')}${suffix}`;
}

/** The options of a day of the week: none, then Monday to Sunday (1 to 7). */
export function weekdayOptions(): {
  value: number | null;
  label: string;
  accessibilityLabel: string;
}[] {
  return [
    { value: null, label: text.noWeekday, accessibilityLabel: text.noWeekday },
    ...text.weekdaysShort.map((label, i) => ({
      value: i + 1,
      label,
      accessibilityLabel: text.weekdays[i]!,
    })),
  ];
}
