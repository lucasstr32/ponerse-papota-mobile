import type { PlannedSet } from './types';

/** One slot of the day: its planned sets (warm-ups included) and its rest after each set. */
export interface DurationItem {
  sets: readonly PlannedSet[];
  restSeconds: number;
}

export interface DurationOptions {
  secondsPerSet?: number;
  secondsPerWarmup?: number;
}

export const DEFAULT_SECONDS_PER_SET = 40;
export const DEFAULT_SECONDS_PER_WARMUP = 60;

/**
 * Estimated duration of a day in seconds. Each work or control set takes `secondsPerSet`
 * plus the rest of its slot; a warm-up takes `secondsPerWarmup` with no rest of its own. The
 * rest after the last work set of the day is not counted. A superset slot that rests only
 * after its partner comes with `restSeconds` 0.
 */
export function estimateDuration(
  items: readonly DurationItem[],
  options: DurationOptions = {},
): number {
  const secondsPerSet = options.secondsPerSet ?? DEFAULT_SECONDS_PER_SET;
  const secondsPerWarmup = options.secondsPerWarmup ?? DEFAULT_SECONDS_PER_WARMUP;
  let total = 0;
  let lastRest = 0;
  for (const item of items) {
    for (const set of item.sets) {
      if (set.type === 'warmup') {
        total += secondsPerWarmup;
      } else {
        total += secondsPerSet + item.restSeconds;
        lastRest = item.restSeconds;
      }
    }
  }
  return total - lastRest;
}
