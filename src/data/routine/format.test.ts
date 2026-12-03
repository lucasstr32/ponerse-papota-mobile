import {
  array,
  assert,
  boolean,
  constant,
  integer,
  jsonValue,
  oneof,
  property,
  sample,
  string,
  tuple,
} from 'fast-check';

import { minimalBackup } from '@/data/backup/backup.fixtures';
import { serializeBackup } from '@/data/backup/format';
import {
  MAX_ROUTINE_CHARS,
  parseRoutine,
  ROUTINE_FORMAT,
  ROUTINE_VERSION,
  serializeRoutine,
  shareableVideoUrl,
  type RoutineDocument,
} from '@/data/routine/format';
import { minimalRoutine, routineArb } from '@/data/routine/routine.fixtures';
import { MUSCLE_GROUPS } from '@/data/enums';
import {
  MAX_LABEL_CHARS,
  MAX_NAME_CHARS,
  MAX_NOTE_CHARS,
  MAX_ROUTINE_DAYS,
  MAX_ROUTINE_SLOTS,
  MAX_URL_CHARS,
  MAX_WAVE_WEEKS_CHARS,
} from '@/data/validation';
import { absoluteWeeks, relativeWeeks } from '@/domain/routine-weights';
import { parseWeeks } from '@/domain/weeks';

function parse(doc: unknown) {
  return parseRoutine(JSON.stringify(doc));
}

/** The issues of a document that must be invalid. */
function issuesOf(doc: unknown): string[] {
  const result = parse(doc);
  if (result.ok) throw new Error('Expected an invalid routine');
  expect(result.error).toBe('invalid');
  return result.issues;
}

function change(edit: (doc: RoutineDocument) => void): RoutineDocument {
  const doc = minimalRoutine();
  edit(doc);
  return doc;
}

describe('shareableVideoUrl', () => {
  it.each(['https://x.y/v', 'HTTP://x.y', 'hTtPs://x'])('keeps the web link %s', (url) => {
    expect(shareableVideoUrl(url)).toBe(url);
  });

  it.each([
    'file:///sdcard/a.mp4',
    'content://media/1',
    'javascript:alert(1)',
    'x.y/v',
    '',
    '  https://x',
    'https:x',
    'http:/x',
    'https:\\\\x',
    '\thttps://x',
    '\nhttps://x',
    'httpx://x',
    null,
  ])('drops %j', (url) => {
    expect(shareableVideoUrl(url)).toBeNull();
  });
});

function withWeeks(text: string, weights = true): RoutineDocument {
  return change((doc) => {
    doc.weights = weights;
    doc.slots[0]!.weeks = text;
    if (!weights) doc.slots.forEach((slot) => (slot.kg = null));
  });
}

describe('the weeks of a slot', () => {
  it('accepts a text as long as the limit', () => {
    expect(parse(withWeeks('a'.repeat(MAX_WAVE_WEEKS_CHARS))).ok).toBe(true);
  });

  it('refuses one character more', () => {
    const issues = issuesOf(withWeeks('a'.repeat(MAX_WAVE_WEEKS_CHARS + 1)));
    expect(issues.some((issue) => /^slots\.0\.weeks: /.test(issue))).toBe(true);
  });

  it('refuses a long run of digits quickly', () => {
    const text = serializeRoutine(withWeeks('1'.repeat(50_000), false));
    // Only the parser is timed, and the fastest of three runs tells the cost without noise.
    let fastest = Infinity;
    const results: ReturnType<typeof parseRoutine>[] = [];
    for (let run = 0; run < 3; run++) {
      const start = performance.now();
      results.push(parseRoutine(text));
      fastest = Math.min(fastest, performance.now() - start);
    }
    expect(fastest).toBeLessThan(200);
    const result = results[0]!;
    if (result.ok) throw new Error('Expected an invalid routine');
    expect(result.issues.some((issue) => /^slots\.0\.weeks: /.test(issue))).toBe(true);
  });
});

describe('the numbers in the weeks', () => {
  const inWeeks = (issue: string) => /^slots\.0\.weeks: /.test(issue);

  it.each(['1x5@1000', '1x5@0', '1x5@0.01', '1x5@1000%', '1x5@100\n1x5@0.125'])(
    'accepts %j with weights',
    (text) => {
      expect(parse(withWeeks(text)).ok).toBe(true);
    },
  );

  it.each([
    '1x5@1000.01',
    '1x5@1000.01%',
    '1x5@0.001 + 1x5@100',
    `1x5@${'1'.repeat(400)}`,
    '1x5@1000000000000000000000',
  ])('refuses %j with weights', (text) => {
    expect(issuesOf(withWeeks(text)).some(inWeeks)).toBe(true);
  });

  it.each(['1x5@100\n1x5@10000000', '1x5@100\n1x5@1000%'])('accepts %j without weights', (text) => {
    expect(parse(withWeeks(text, false)).ok).toBe(true);
  });

  it.each(['1x5@100\n1x5@10000000.01', '1x5@100\n1x5@1000.01%'])(
    'refuses %j without weights',
    (text) => {
      expect(issuesOf(withWeeks(text, false)).some(inWeeks)).toBe(true);
    },
  );

  it('refuses any number too big to travel', () => {
    const digits = array(integer({ min: 0, max: 9 }), { minLength: 8, maxLength: 399 }).map(
      (list) => list.join(''),
    );
    const big = tuple(
      integer({ min: 1, max: 9 }),
      digits,
      oneof(constant(''), constant('.5')),
      boolean(),
    ).map(([first, rest, decimals, pct]) => `${first}${rest}${decimals}${pct ? '%' : ''}`);
    assert(
      property(big, boolean(), (value, weights) => {
        const issues = issuesOf(withWeeks(`1x5@100\n1x5@${value}`, weights));
        expect(issues.some(inWeeks)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('rewrites any number inside the limits without exponents or lost segments', () => {
    const kgArb = oneof(
      constant(0),
      integer({ min: 1, max: 100_000 }).map((cents) => cents / 100),
    );
    const segment = tuple(kgArb, boolean()).map(([value, pct]) => `1x5@${value}${pct ? '%' : ''}`);
    const weeksArb = array(array(segment, { minLength: 1, maxLength: 3 }), {
      minLength: 1,
      maxLength: 4,
    }).map((lines) => lines.map((line) => line.join(' + ')).join('\n'));
    const start = integer({ min: 1, max: 100_000 }).map((cents) => cents / 100);
    assert(
      property(weeksArb, start, (text, startKg) => {
        const rewritten = absoluteWeeks(relativeWeeks(text), startKg);
        expect(rewritten).not.toMatch(/e[+-]|Infinity|NaN/i);
        expect(parseWeeks(rewritten).flat()).toHaveLength(parseWeeks(text).flat().length);
      }),
      { numRuns: 100 },
    );
  });
});

describe('the limits of a routine file', () => {
  const issueAt = (path: string) => (issue: string) => issue.startsWith(`${path}: `);

  /** Each row: the path of the text, its cap, and how to write a value of it in a document. */
  const TEXTS: [path: string, cap: number, write: (doc: RoutineDocument, value: string) => void][] =
    [
      ['program.name', MAX_NAME_CHARS, (doc, v) => void (doc.program.name = v)],
      ['blocks.0.name', MAX_NAME_CHARS, (doc, v) => void (doc.blocks[0]!.name = v)],
      ['days.0.name', MAX_NAME_CHARS, (doc, v) => void (doc.days[0]!.name = v)],
      [
        'customExercises.0.name',
        MAX_NAME_CHARS,
        (doc, v) => void (doc.customExercises[0]!.name = v),
      ],
      [
        'days.0.ref',
        MAX_LABEL_CHARS,
        (doc, v) => {
          doc.days[0]!.ref = v;
          doc.slots[0]!.day = v;
        },
      ],
      [
        'slots.0.day',
        MAX_LABEL_CHARS,
        (doc, v) => {
          doc.days[0]!.ref = v;
          doc.slots[0]!.day = v;
        },
      ],
      [
        'slots.0.supersetGroup',
        MAX_LABEL_CHARS,
        (doc, v) => void (doc.slots[0]!.supersetGroup = v),
      ],
      ['slots.0.rirTarget', MAX_LABEL_CHARS, (doc, v) => void (doc.slots[0]!.rirTarget = v)],
      ['blocks.0.rirByWeek.0', MAX_LABEL_CHARS, (doc, v) => void (doc.blocks[0]!.rirByWeek[0] = v)],
      ['slots.0.note', MAX_NOTE_CHARS, (doc, v) => void (doc.slots[0]!.note = v)],
      [
        'customExercises.0.techniqueNote',
        MAX_NOTE_CHARS,
        (doc, v) => void (doc.customExercises[0]!.techniqueNote = v),
      ],
      [
        'customExercises.0.videoUrl',
        MAX_URL_CHARS,
        (doc, v) => void (doc.customExercises[0]!.videoUrl = `https://x.y/${v}`),
      ],
    ];

  it.each(TEXTS)('accepts %s as long as its cap', (_path, cap, write) => {
    const doc = minimalRoutine();
    // The link has a prefix of 12 characters.
    write(doc, 'a'.repeat(_path.endsWith('videoUrl') ? cap - 12 : cap));
    expect(parse(doc).ok).toBe(true);
  });

  it.each(TEXTS)('refuses %s one character over its cap', (path, cap, write) => {
    const doc = minimalRoutine();
    write(doc, 'a'.repeat(path.endsWith('videoUrl') ? cap - 11 : cap + 1));
    expect(issuesOf(doc).some(issueAt(path))).toBe(true);
  });

  const withDays = (count: number) =>
    change((doc) => {
      doc.days = Array.from({ length: count }, (_, i) => ({
        ref: `d${i + 1}`,
        name: `Día ${i + 1}`,
        weekday: null,
      }));
      doc.slots.forEach((slot) => (slot.day = 'd1'));
    });
  const withSlots = (count: number) =>
    change((doc) => {
      doc.slots = Array.from({ length: count }, () => ({ ...doc.slots[0]! }));
    });
  const withOwn = (count: number) =>
    change((doc) => {
      doc.customExercises = Array.from({ length: count }, (_, i) => ({
        ...doc.customExercises[0]!,
        id: `own${i}`,
      }));
    });
  const withSecondary = (count: number) =>
    change((doc) => {
      doc.customExercises[0]!.secondaryGroups = Array.from({ length: count }, (_, i) => ({
        group: MUSCLE_GROUPS[i % MUSCLE_GROUPS.length]!,
        weight: 0.5,
      }));
    });
  const withRir = (count: number) =>
    change((doc) => {
      doc.blocks[0]!.weeks = count;
      doc.blocks[0]!.rirByWeek = Array.from({ length: count }, () => '2');
    });

  it.each([
    ['days', MAX_ROUTINE_DAYS, withDays],
    ['slots', MAX_ROUTINE_SLOTS, withSlots],
    ['customExercises', MAX_ROUTINE_SLOTS, withOwn],
    ['customExercises.0.secondaryGroups', MUSCLE_GROUPS.length, withSecondary],
  ] as const)('accepts as many %s as its cap, and refuses one more', (path, cap, build) => {
    expect(parse(build(cap)).ok).toBe(true);
    expect(issuesOf(build(cap + 1)).some(issueAt(path))).toBe(true);
  });

  it('refuses more than 12 weeks of RIR labels with the cap of the list', () => {
    expect(parse(withRir(12)).ok).toBe(true);
    const issues = issuesOf(withRir(13));
    expect(issues.some((issue) => /^blocks\.0\.rirByWeek: .*(too big|at most)/i.test(issue))).toBe(
      true,
    );
  });
});

describe('parseRoutine', () => {
  it('accepts the minimal routine and gives back the same data', () => {
    const result = parse(minimalRoutine());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.routine).toEqual(minimalRoutine());
  });

  it('accepts any generated routine', () => {
    assert(
      property(routineArb, (doc) => {
        const result = parseRoutine(serializeRoutine(doc));
        if (!result.ok) throw new Error(result.issues.join('\n'));
      }),
      { numRuns: 100 },
    );
  });

  it('generates routines with percentages, zero weights and junk lines in their weeks', () => {
    const weeks = sample(routineArb, 200).flatMap((doc) => doc.slots.map((slot) => slot.weeks));
    const lines = weeks.flatMap((text) => text.split('\n'));
    expect(lines.some((line) => /@\d+(\.\d+)?%/.test(line))).toBe(true);
    expect(lines.some((line) => /@0(?![.\d])/.test(line))).toBe(true);
    expect(lines.some((line) => line !== '' && !line.includes('@'))).toBe(true);
  });

  it('rejects a deeply nested program name without throwing', () => {
    const nested = '['.repeat(5000) + ']'.repeat(5000);
    const input = serializeRoutine(minimalRoutine()).replace('"Programa"', nested);
    const result = parseRoutine(input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe('invalid');
    expect(result.issues.some((issue) => issue.startsWith('program.name:'))).toBe(true);
  });

  it('ignores a byte order mark at the start', () => {
    expect(parseRoutine(`\u{FEFF}${serializeRoutine(minimalRoutine())}`).ok).toBe(true);
  });

  it('rejects a text that is too long', () => {
    const result = parseRoutine(' '.repeat(MAX_ROUTINE_CHARS + 1));
    expect(result).toEqual({ ok: false, error: 'tooLarge', issues: [] });
  });

  it('rejects text that is not JSON', () => {
    expect(parseRoutine('{"format"')).toMatchObject({ ok: false, error: 'notJson' });
    expect(parseRoutine('')).toMatchObject({ ok: false, error: 'notJson' });
  });

  it('rejects JSON that is not a routine', () => {
    for (const text of ['[]', '3', 'null', '{}', '{"format":"other"}']) {
      expect(parseRoutine(text)).toMatchObject({ ok: false, error: 'notARoutine' });
    }
  });

  it('recognizes a backup', () => {
    expect(parseRoutine(serializeBackup(minimalBackup()))).toMatchObject({
      ok: false,
      error: 'isBackup',
    });
  });

  it('recognizes a newer version', () => {
    const doc = { ...minimalRoutine(), version: ROUTINE_VERSION + 1 };
    expect(parse(doc)).toMatchObject({ ok: false, error: 'newerVersion' });
  });

  it('rejects an older or odd version as invalid', () => {
    expect(parse({ ...minimalRoutine(), version: 0 })).toMatchObject({ error: 'invalid' });
    expect(parse({ ...minimalRoutine(), version: '1' })).toMatchObject({ error: 'invalid' });
  });

  it('rejects an extra key at any level', () => {
    const slot = change((doc) => {
      (doc.slots[0] as Record<string, unknown>)['offsetKg'] = 0;
    });
    expect(issuesOf(slot).join('\n')).toContain('slots.0');
    expect(issuesOf({ ...minimalRoutine(), sessions: [] }).join('\n')).toContain('sessions');
    const day = change((doc) => {
      (doc.days[0] as Record<string, unknown>)['id'] = 'x';
    });
    expect(issuesOf(day)).not.toEqual([]);
    const own = change((doc) => {
      (doc.customExercises[0] as Record<string, unknown>)['isBase'] = false;
    });
    expect(issuesOf(own)).not.toEqual([]);
  });

  it('rejects more than one block and a file without days', () => {
    const two = change((doc) => doc.blocks.push(doc.blocks[0]!));
    expect(issuesOf(two)).not.toEqual([]);
    expect(issuesOf(change((doc) => (doc.days = [])))).not.toEqual([]);
  });

  it('rejects out of range values', () => {
    expect(issuesOf(change((doc) => (doc.slots[0]!.sets = 0)))).not.toEqual([]);
    expect(issuesOf(change((doc) => (doc.slots[1]!.kg = 1.234)))).not.toEqual([]);
    expect(issuesOf(change((doc) => (doc.customExercises[0]!.id = 'Bad Id')))).not.toEqual([]);
  });

  describe('integrity', () => {
    it('T1: a day reference is not repeated', () => {
      const issues = issuesOf(change((doc) => (doc.days[1]!.ref = 'd1')));
      expect(issues).toContain('days.1.ref: Duplicated day reference');
    });

    it('T2: a slot points at a day of the file', () => {
      const issues = issuesOf(change((doc) => (doc.slots[0]!.day = 'ghost')));
      expect(issues).toContain('slots.0.day: Points to a day that is not in the file');
    });

    it('T3: an own exercise id is not repeated', () => {
      const issues = issuesOf(change((doc) => doc.customExercises.push(doc.customExercises[0]!)));
      expect(issues).toContain('customExercises.1.id: Duplicated exercise id');
    });

    it('T4: repMax is not below repMin', () => {
      const issues = issuesOf(change((doc) => (doc.slots[1]!.repMax = 2)));
      expect(issues).toContain('slots.1.repMax: repMax cannot be below repMin');
    });

    it('T5: one RIR label per week and a deload week inside the block', () => {
      const labels = issuesOf(change((doc) => doc.blocks[0]!.rirByWeek.pop()));
      expect(labels).toContain('blocks.0.rirByWeek: rirByWeek needs one entry per week');
      const deload = issuesOf(change((doc) => (doc.blocks[0]!.deloadWeek = 4)));
      expect(deload).toContain('blocks.0.deloadWeek: deloadWeek must be inside the block');
    });

    it('T6: without weights there is no kg and the weeks are relative', () => {
      const relative = (doc: RoutineDocument) => {
        doc.weights = false;
        doc.slots[0]!.weeks = '4x6@100\n4x5@106.67';
        for (const slot of doc.slots) slot.kg = null;
      };
      expect(parse(change(relative)).ok).toBe(true);

      const withKg = issuesOf(
        change((doc) => {
          relative(doc);
          doc.slots[1]!.kg = 60;
        }),
      );
      expect(withKg).toContain('slots.1.kg: A routine without weights has no kg');

      const absolute = issuesOf(
        change((doc) => {
          relative(doc);
          doc.slots[0]!.weeks = '4x6@75\n4x5@80';
        }),
      );
      expect(absolute).toContain(
        'slots.0.weeks: The weeks of a routine without weights are relative to 100',
      );
    });
  });

  it('reports at most 20 issues', () => {
    const doc = change((doc) => {
      doc.slots = Array.from({ length: 30 }, () => ({ ...doc.slots[0]!, day: 'ghost' }));
    });
    expect(issuesOf(doc)).toHaveLength(20);
  });

  it('never throws, whatever the text', () => {
    assert(property(string(), (text) => void parseRoutine(text)));
    assert(property(jsonValue(), (value) => void parseRoutine(JSON.stringify(value))));
  });

  it('never throws on a routine with one field damaged, and says what is wrong', () => {
    assert(
      property(routineArb, jsonValue(), (doc, junk) => {
        for (const key of Object.keys(doc)) {
          const result = parse({ ...doc, [key]: junk });
          if (key === 'format') {
            if (junk !== ROUTINE_FORMAT) {
              expect(result).toMatchObject({ ok: false });
              expect(['notARoutine', 'isBackup']).toContain((result as { error: string }).error);
            }
          } else if (key === 'version') {
            if (junk !== ROUTINE_VERSION) {
              expect(result).toMatchObject({ ok: false });
              expect(['invalid', 'newerVersion']).toContain((result as { error: string }).error);
            }
          } else if (!result.ok) {
            // A damaged value can still be valid (an empty list of blocks, for one).
            expect(result.error).toBe('invalid');
            expect(result.issues.length).toBeGreaterThan(0);
          }
        }
      }),
      { numRuns: 50 },
    );
  });

  it.each([1.234, 5000])('checks integrity even when a kg of %s fails its check', (value) => {
    const issues = issuesOf(
      change((doc) => {
        doc.days = [{ ref: 'd1', name: 'Pierna', weekday: 1 }];
        doc.slots[1]!.kg = value;
        doc.slots[0]!.day = 'ghost';
      }),
    );
    expect(issues).toContainEqual(expect.stringMatching(/^slots\.1\.kg: /));
    expect(issues).toContain('slots.0.day: Points to a day that is not in the file');
  });
});
