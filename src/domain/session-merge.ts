/** What identifies a session when two histories are merged. */
export interface SessionKey {
  id: string;
  /** ISO 8601 with a numeric offset. Two texts with different offsets can be the same instant. */
  createdAt: string;
}

export interface MergeSkip {
  id: string;
  reason: 'sameId' | 'sameInstant';
}

export interface SessionMergePlan {
  /** Ids of the incoming sessions to add, in the order they came. */
  add: string[];
  skipped: MergeSkip[];
}

/**
 * Decides which incoming sessions a merge adds. What is local wins: an incoming session
 * with the id or the instant of a local one, or of an incoming one already accepted, is
 * skipped. When both match, the reason is `sameId`.
 */
export function planSessionMerge(
  local: readonly SessionKey[],
  incoming: readonly SessionKey[],
): SessionMergePlan {
  const ids = new Set(local.map((session) => session.id));
  const instants = new Set(local.map((session) => Date.parse(session.createdAt)));
  const add: string[] = [];
  const skipped: MergeSkip[] = [];
  for (const session of incoming) {
    const instant = Date.parse(session.createdAt);
    if (ids.has(session.id)) {
      skipped.push({ id: session.id, reason: 'sameId' });
    } else if (instants.has(instant)) {
      skipped.push({ id: session.id, reason: 'sameInstant' });
    } else {
      add.push(session.id);
      ids.add(session.id);
      instants.add(instant);
    }
  }
  return { add, skipped };
}
