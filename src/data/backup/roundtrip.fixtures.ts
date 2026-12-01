import type { BackupDocument } from '@/data/backup/format';
import type { AppDatabase } from '@/data/db';
import {
  adjustmentLogs,
  blocks,
  days,
  entries,
  goals,
  programs,
  sessions,
  setLogs,
  slots,
} from '@/data/schema';

/** The plan and the log of a backup, inserted row by row; its exercises must already exist. */
export function insertLog<R>(db: AppDatabase<R>, doc: BackupDocument): void {
  if (doc.programs.length > 0) db.insert(programs).values(doc.programs).run();
  if (doc.blocks.length > 0) db.insert(blocks).values(doc.blocks).run();
  if (doc.days.length > 0) db.insert(days).values(doc.days).run();
  if (doc.slots.length > 0) db.insert(slots).values(doc.slots).run();
  if (doc.goals.length > 0) db.insert(goals).values(doc.goals).run();
  if (doc.sessions.length > 0) db.insert(sessions).values(doc.sessions).run();
  if (doc.entries.length > 0) db.insert(entries).values(doc.entries).run();
  if (doc.setLogs.length > 0) db.insert(setLogs).values(doc.setLogs).run();
  if (doc.adjustments.length > 0) db.insert(adjustmentLogs).values(doc.adjustments).run();
}
