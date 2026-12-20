import type { LineEnding, TextEncoding } from '../../../shared/ipc'

export type RecoverySnapshot = {
  target: string
  encoding: TextEncoding
  lineEnding: LineEnding
  markdown: string
}

export type RecoveryTracker = {
  shouldWrite(tabId: string, snapshot: RecoverySnapshot): boolean
  markAttempt(tabId: string, snapshot: RecoverySnapshot): void
  markFailed(tabId: string, snapshot: RecoverySnapshot): void
  forget(tabId: string): void
  retain(tabIds: ReadonlySet<string>): void
}

function sameSnapshot(a: RecoverySnapshot | undefined, b: RecoverySnapshot): boolean {
  return (
    a !== undefined &&
    a.target === b.target &&
    a.encoding === b.encoding &&
    a.lineEnding === b.lineEnding &&
    a.markdown === b.markdown
  )
}

export function createRecoveryTracker(): RecoveryTracker {
  const latest = new Map<string, RecoverySnapshot>()
  return {
    shouldWrite(tabId, snapshot) {
      return !sameSnapshot(latest.get(tabId), snapshot)
    },
    markAttempt(tabId, snapshot) {
      latest.set(tabId, snapshot)
    },
    markFailed(tabId, snapshot) {
      if (sameSnapshot(latest.get(tabId), snapshot)) latest.delete(tabId)
    },
    forget(tabId) {
      latest.delete(tabId)
    },
    retain(tabIds) {
      for (const tabId of latest.keys()) {
        if (!tabIds.has(tabId)) latest.delete(tabId)
      }
    },
  }
}
