import {
  assert,
  constant,
  constantFrom,
  jsonValue,
  oneof,
  option,
  property,
  sample,
  string,
  tuple,
} from 'fast-check';

import { backupArb, minimalBackup, textArb } from '@/data/backup/backup.fixtures';
import {
  backupDocument,
  BACKUP_FORMAT,
  MAX_BACKUP_CHARS,
  parseBackup,
  serializeBackup,
  type BackupDocument,
} from '@/data/backup/format';

function parseDoc(doc: unknown) {
  return parseBackup(JSON.stringify(doc));
}

function failure(doc: unknown) {
  const result = parseDoc(doc);
  if (result.ok) throw new Error('The backup should have been rejected');
  return result;
}

/** The minimal backup after a change; `change` receives a fresh copy. */
function changed(change: (doc: BackupDocument) => void): BackupDocument {
  const doc = minimalBackup();
  change(doc);
  return doc;
}

describe('parseBackup', () => {
  it('accepts the minimal backup', () => {
    expect(parseDoc(minimalBackup()).ok).toBe(true);
  });

  it('accepts every generated backup', () => {
    assert(
      property(backupArb, (doc) => {
        const result = parseDoc(doc);
        if (!result.ok) throw new Error(result.issues.join('\n'));
      }),
      { numRuns: 100 },
    );
  });

  it('keeps what it read when the text is serialized again', () => {
    const result = parseBackup(serializeBackup(minimalBackup()));
    expect(result.ok && result.backup).toEqual(minimalBackup());
  });
});

describe('byte order mark', () => {
  const BOM = '﻿';

  it('ignores a BOM at the start of the text', () => {
    expect(parseBackup(BOM + serializeBackup(minimalBackup())).ok).toBe(true);
  });

  it('rejects a text that is only a BOM', () => {
    const result = parseBackup(BOM);
    expect(!result.ok && result.error).toBe('notJson');
  });

  it('does not remove a BOM from the middle of the text', () => {
    const text = serializeBackup(minimalBackup());
    const result = parseBackup('{' + BOM + text.slice(1));
    expect(!result.ok && result.error).toBe('notJson');
  });

  it('gives the same result with or without a BOM', () => {
    assert(
      property(backupArb, (doc) => {
        const text = serializeBackup(doc);
        expect(parseBackup(BOM + text)).toEqual(parseBackup(text));
      }),
      { numRuns: 30 },
    );
  });
});

describe('error codes', () => {
  it('tooLarge for a text over the limit', () => {
    expect(parseBackup('x'.repeat(MAX_BACKUP_CHARS + 1))).toEqual({
      ok: false,
      error: 'tooLarge',
      issues: [],
    });
  });

  it('notJson for text that is not JSON, including a truncated backup', () => {
    expect(parseBackup('{"format":')).toMatchObject({ ok: false, error: 'notJson' });
    expect(parseBackup('not json')).toMatchObject({ ok: false, error: 'notJson' });
    const text = serializeBackup(minimalBackup());
    expect(parseBackup(text.slice(0, text.length - 5))).toMatchObject({
      ok: false,
      error: 'notJson',
    });
  });

  it('notABackup for another format or a value that is not an object', () => {
    expect(failure({ format: 'gymtracker-routine', version: 1 }).error).toBe('notABackup');
    expect(failure({ version: 1 }).error).toBe('notABackup');
    expect(failure([]).error).toBe('notABackup');
    expect(failure(null).error).toBe('notABackup');
    expect(failure(3).error).toBe('notABackup');
  });

  it('newerVersion for a version after the one the app reads', () => {
    expect(failure({ ...minimalBackup(), version: 2 }).error).toBe('newerVersion');
    expect(failure({ format: BACKUP_FORMAT, version: 99 }).error).toBe('newerVersion');
  });

  it.each([0, '1', 1.5, null, -1])('invalid for version %p', (version) => {
    expect(failure({ ...minimalBackup(), version }).error).toBe('invalid');
  });

  it('invalid for an unknown key, too many decimals or a timestamp with Z', () => {
    expect(failure({ ...minimalBackup(), extra: 1 }).error).toBe('invalid');
    expect(
      failure(
        changed((doc) => {
          doc.slots[0]!.kg = 82.505;
        }),
      ).error,
    ).toBe('invalid');
    expect(
      failure({ ...minimalBackup(), exportedAt: '2026-12-01T09:00:00.000000-03:00' }).error,
    ).toBe('invalid');
    expect(failure({ ...minimalBackup(), exportedAt: '2026-12-01T09:00:00.000Z' }).error).toBe(
      'invalid',
    );
  });

  it('invalid for a missing table', () => {
    const { sessions: _removed, ...rest } = minimalBackup();
    expect(failure(rest).error).toBe('invalid');
  });
});

describe('integrity', () => {
  function issuesOf(doc: BackupDocument): string[] {
    return failure(doc).issues;
  }

  it('I1: rejects a repeated primary key in every table', () => {
    const doc = minimalBackup();
    const keys: [keyof BackupDocument, string][] = [
      ['exercises', 'exercises.1'],
      ['programs', 'programs.1'],
      ['blocks', 'blocks.1'],
      ['days', 'days.1'],
      ['slots', 'slots.1'],
      ['goals', 'goals.1'],
      ['sessions', 'sessions.1'],
      ['entries', 'entries.1'],
      ['setLogs', 'setLogs.1'],
      ['adjustments', 'adjustments.1'],
    ];
    for (const [table, path] of keys) {
      const copy = JSON.parse(JSON.stringify(doc)) as Record<string, unknown[]>;
      copy[table]!.push(structuredClone(copy[table]![0]));
      expect(issuesOf(copy as unknown as BackupDocument).join('\n')).toContain(path);
    }
  });

  it('I1: rejects a repeated pair of alternatives', () => {
    const doc = changed((d) => {
      d.exercises.push({ ...d.exercises[0]!, id: 'other' });
      d.alternatives.push(
        { exerciseId: 'own-press', alternativeId: 'other', position: 0 },
        { exerciseId: 'own-press', alternativeId: 'other', position: 1 },
      );
    });
    expect(issuesOf(doc).join('\n')).toContain('alternatives.1');
  });

  it('I2: rejects a repeated position and an alternative that does not exist', () => {
    const repeated = changed((d) => {
      d.exercises.push({ ...d.exercises[0]!, id: 'other' }, { ...d.exercises[0]!, id: 'third' });
      d.alternatives.push(
        { exerciseId: 'own-press', alternativeId: 'other', position: 0 },
        { exerciseId: 'own-press', alternativeId: 'third', position: 0 },
      );
    });
    expect(issuesOf(repeated).join('\n')).toContain('alternatives.1');

    const missing = changed((d) => {
      d.alternatives.push({ exerciseId: 'own-press', alternativeId: 'ghost', position: 0 });
    });
    expect(issuesOf(missing)).toEqual([expect.stringContaining('alternatives.0.alternativeId')]);
  });

  it.each([
    ['blocks.0.programId', (d: BackupDocument) => (d.blocks[0]!.programId = 'ghost')],
    ['days.0.programId', (d: BackupDocument) => (d.days[0]!.programId = 'ghost')],
    ['slots.0.dayId', (d: BackupDocument) => (d.slots[0]!.dayId = 'ghost')],
    ['slots.0.exerciseId', (d: BackupDocument) => (d.slots[0]!.exerciseId = 'ghost')],
    ['goals.0.exerciseId', (d: BackupDocument) => (d.goals[0]!.exerciseId = 'ghost')],
  ])('I3: rejects %s pointing nowhere', (path, change) => {
    expect(issuesOf(changed(change)).join('\n')).toContain(path);
  });

  it('I3: allows a goal without an exercise', () => {
    const doc = changed((d) => {
      d.goals[0] = {
        ...d.goals[0]!,
        exerciseId: null,
        type: 'frequency',
        kg: null,
        reps: null,
      };
    });
    expect(parseDoc(doc).ok).toBe(true);
  });

  it.each([
    ['entries.0.sessionId', (d: BackupDocument) => (d.entries[0]!.sessionId = 'ghost')],
    ['entries.0.exerciseId', (d: BackupDocument) => (d.entries[0]!.exerciseId = 'ghost')],
    ['setLogs.0.entryId', (d: BackupDocument) => (d.setLogs[0]!.entryId = 'ghost')],
    ['adjustments.0.sessionId', (d: BackupDocument) => (d.adjustments[0]!.sessionId = 'ghost')],
  ])('I4: rejects %s pointing nowhere', (path, change) => {
    expect(issuesOf(changed(change)).join('\n')).toContain(path);
  });

  it('I5: rejects two active programs', () => {
    const doc = changed((d) => {
      d.programs.push({ ...d.programs[0]!, id: 'p2' });
    });
    expect(issuesOf(doc)).toEqual([expect.stringContaining('programs.1.active')]);
  });

  it('I6: rejects two sessions with the same instant under different offsets', () => {
    const doc = changed((d) => {
      d.sessions.push({ ...d.sessions[0]!, id: 'se2', createdAt: '2026-11-28T13:00:00.000+00:00' });
    });
    expect(issuesOf(doc)).toEqual([expect.stringContaining('sessions.1')]);
  });

  it('reports at most 20 issues', () => {
    const doc = changed((d) => {
      d.setLogs = Array.from({ length: 50 }, (_, i) => ({
        ...d.setLogs[0]!,
        id: `x${i}`,
        entryId: 'ghost',
      }));
    });
    expect(issuesOf(doc)).toHaveLength(20);
  });
});

/** Every path (object keys and array indexes) to a node of the value, leaves and subtrees, without the root. */
function pathsOf(value: unknown, prefix: (string | number)[] = []): (string | number)[][] {
  if (typeof value !== 'object' || value === null) return [];
  const keys: (string | number)[] = Array.isArray(value)
    ? value.map((_, index) => index)
    : Object.keys(value);
  return keys.flatMap((key) => {
    const path = [...prefix, key];
    return [path, ...pathsOf((value as Record<string | number, unknown>)[key], path)];
  });
}

/** A copy of the document with the node at `path` replaced, or removed when `replacement` is undefined. */
function applyChange(doc: unknown, path: (string | number)[], replacement: unknown): unknown {
  const copy = structuredClone(doc);
  let parent = copy as Record<string | number, unknown>;
  for (const key of path.slice(0, -1)) parent = parent[key] as Record<string | number, unknown>;
  const last = path[path.length - 1]!;
  if (replacement !== undefined) {
    parent[last] = replacement;
  } else if (Array.isArray(parent)) {
    parent.splice(last as number, 1);
  } else {
    delete parent[last];
  }
  return copy;
}

const ERROR_CODES = ['tooLarge', 'notJson', 'notABackup', 'newerVersion', 'invalid'];

describe('textArb', () => {
  it('generates text with quotes, backslashes, newlines and emoji', () => {
    const samples = sample(textArb, { numRuns: 500, seed: 42 });
    for (const special of ['"', '\\', '\n', '\u{1F4AA}']) {
      expect(samples.some((s) => s.includes(special))).toBe(true);
    }
    const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    expect(samples.some((s) => s.includes('\u0000'))).toBe(false);
    expect(samples.some((s) => lone.test(s))).toBe(false);
  });
});

describe('parseBackup never throws', () => {
  it('on a valid backup with one part replaced or removed', () => {
    const changedBackup = oneof(constant(minimalBackup()), backupArb).chain((doc) =>
      tuple(
        constant(doc),
        constantFrom(...pathsOf(doc)),
        option(jsonValue(), { nil: undefined, freq: 4 }),
      ),
    );
    let reachedSchema = 0;
    assert(
      property(changedBackup, ([doc, path, replacement]) => {
        const result = parseBackup(JSON.stringify(applyChange(doc, path, replacement)));
        expect(typeof result.ok).toBe('boolean');
        if (!result.ok) {
          expect(ERROR_CODES).toContain(result.error);
          expect(Array.isArray(result.issues)).toBe(true);
          expect(result.issues.every((issue) => typeof issue === 'string')).toBe(true);
        }
        if (result.ok || result.error === 'invalid') reachedSchema += 1;
      }),
      { numRuns: 200 },
    );
    expect(reachedSchema).toBeGreaterThan(100);
  });

  it('returns invalid if the schema itself throws', () => {
    const spy = jest.spyOn(backupDocument, 'safeParse').mockImplementation(() => {
      throw new Error('boom');
    });
    try {
      expect(parseBackup(serializeBackup(minimalBackup()))).toEqual({
        ok: false,
        error: 'invalid',
        issues: [],
      });
    } finally {
      spy.mockRestore();
    }
  });

  it('on any JSON value or any text', () => {
    assert(
      property(jsonValue(), (value) => {
        const result = parseDoc(value);
        expect(result.ok).toBe(false);
      }),
    );
    assert(
      property(string(), (text) => {
        expect(parseBackup(text).ok).toBe(false);
      }),
    );
  });
});
