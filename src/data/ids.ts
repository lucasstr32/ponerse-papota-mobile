const BASE = 36;
const TIME_WIDTH = 9;
const RANDOM_WIDTH = 10;

/**
 * A new row id: `i`, the time in base 36 (9 digits, so ids sort by creation time) and 10
 * random base 36 digits. It is 20 characters and starts with a letter, so it is never numeric
 * and matches the id pattern. `now` is in milliseconds and `random` returns a value in [0, 1).
 */
export function newId(now: number = Date.now(), random: () => number = Math.random): string {
  const time = now.toString(BASE).padStart(TIME_WIDTH, '0');
  const noise = Math.floor(random() * BASE ** RANDOM_WIDTH)
    .toString(BASE)
    .padStart(RANDOM_WIDTH, '0');
  return `i${time}${noise}`;
}
