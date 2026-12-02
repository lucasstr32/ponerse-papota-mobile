import { serializeBackup, type BackupDocument } from '@/data/backup/format';

const FNV_PRIME = 0x01000193;

/** FNV-1a over UTF-16 code units, 32 bits, from the given offset basis. */
function fnv1a(text: string, seed: number): number {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash;
}

function hex32(value: number): string {
  return value.toString(16).padStart(8, '0');
}

/**
 * A short hash of the content of a backup, without its export time, to compare two states in a
 * log. It is not cryptographic and not meant for security.
 */
export function backupFingerprint(doc: BackupDocument): string {
  const text = serializeBackup({ ...doc, exportedAt: '' });
  return hex32(fnv1a(text, 0x811c9dc5)) + hex32(fnv1a(text, 0x9747b28c));
}

/** The rows of each table of a backup, plus the catalog version. */
export function backupCounts(doc: BackupDocument): Record<string, number> {
  return {
    catalogVersion: doc.catalogVersion,
    exercises: doc.exercises.length,
    alternatives: doc.alternatives.length,
    programs: doc.programs.length,
    blocks: doc.blocks.length,
    days: doc.days.length,
    slots: doc.slots.length,
    goals: doc.goals.length,
    sessions: doc.sessions.length,
    entries: doc.entries.length,
    setLogs: doc.setLogs.length,
    adjustments: doc.adjustments.length,
  };
}
