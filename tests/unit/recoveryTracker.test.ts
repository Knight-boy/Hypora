import { expect, test } from 'vitest'
import { createRecoveryTracker, type RecoverySnapshot } from '../../src/renderer/src/state/recoveryTracker'

const snap = (overrides: Partial<RecoverySnapshot> = {}): RecoverySnapshot => ({
  target: 'D:\\a.md',
  encoding: 'utf8',
  lineEnding: 'lf',
  markdown: 'A',
  ...overrides,
})

test('相同快照跳过，内容/编码/换行/目标变化后重写', () => {
  const tracker = createRecoveryTracker()
  expect(tracker.shouldWrite('t1', snap())).toBe(true)
  tracker.markAttempt('t1', snap())
  expect(tracker.shouldWrite('t1', snap())).toBe(false)
  expect(tracker.shouldWrite('t1', snap({ markdown: 'B' }))).toBe(true)
  expect(tracker.shouldWrite('t1', snap({ encoding: 'utf8-bom' }))).toBe(true)
  expect(tracker.shouldWrite('t1', snap({ lineEnding: 'crlf' }))).toBe(true)
  expect(tracker.shouldWrite('t1', snap({ target: 'other' }))).toBe(true)
})

test('失败只清除匹配该次尝试的记录，旧失败不误清新记录', () => {
  const tracker = createRecoveryTracker()
  const first = snap()
  const second = snap({ markdown: 'B' })
  tracker.markAttempt('t1', first)
  tracker.markFailed('t1', first)
  expect(tracker.shouldWrite('t1', first)).toBe(true)
  tracker.markAttempt('t1', second)
  tracker.markFailed('t1', first)
  expect(tracker.shouldWrite('t1', second)).toBe(false)
})

test('forget 后相同内容重写，retain 移除不在集合的标签', () => {
  const tracker = createRecoveryTracker()
  tracker.markAttempt('t1', snap())
  tracker.markAttempt('t2', snap({ target: 'D:\\b.md' }))
  tracker.forget('t1')
  expect(tracker.shouldWrite('t1', snap())).toBe(true)
  tracker.retain(new Set(['t2']))
  expect(tracker.shouldWrite('t1', snap())).toBe(true)
  expect(tracker.shouldWrite('t2', snap({ target: 'D:\\b.md' }))).toBe(false)
})
