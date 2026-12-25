import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import type { ExternalChange } from '../../src/shared/ipc'
import { createDocumentWatchers } from '../../src/main/lib/externalChange'

function setup(): { a: string; b: string; events: ExternalChange[] } {
  const dir = mkdtempSync(join(tmpdir(), 'hypora-watch-'))
  const a = join(dir, 'a.md')
  const b = join(dir, 'b.md')
  writeFileSync(a, 'A1', 'utf8')
  writeFileSync(b, 'B1', 'utf8')
  return { a, b, events: [] }
}

test('同时监听多个文件，各自的修改都上报', async () => {
  const { a, b } = setup()
  const events: ExternalChange[] = []
  const watchers = createDocumentWatchers((change) => events.push(change))
  watchers.arm(a, 'A1')
  watchers.arm(b, 'B1')

  writeFileSync(a, 'A2', 'utf8')
  writeFileSync(b, 'B2', 'utf8')

  await vi.waitFor(
    () => {
      expect(events).toContainEqual(expect.objectContaining({ kind: 'content', filePath: a, content: 'A2' }))
      expect(events).toContainEqual(expect.objectContaining({ kind: 'content', filePath: b, content: 'B2' }))
    },
    { timeout: 5000 },
  )
  watchers.unwatch(a)
  watchers.unwatch(b)
})

test('unwatch 只停止指定文件，其他文件仍上报', async () => {
  const { a, b } = setup()
  const events: ExternalChange[] = []
  const watchers = createDocumentWatchers((change) => events.push(change))
  watchers.arm(a, 'A1')
  watchers.arm(b, 'B1')
  watchers.unwatch(a)

  writeFileSync(a, 'A2', 'utf8')
  writeFileSync(b, 'B2', 'utf8')

  await vi.waitFor(
    () => {
      expect(events).toContainEqual(expect.objectContaining({ kind: 'content', filePath: b, content: 'B2' }))
    },
    { timeout: 5000 },
  )
  // 等待超过防抖时间后，被取消监听的文件仍不应有任何事件。
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(events.filter((event) => event.filePath === a)).toEqual([])
  watchers.unwatch(b)
})

test('重新 arm 同一文件会重置基线且不产生重复监听', async () => {
  const { a } = setup()
  const events: ExternalChange[] = []
  const watchers = createDocumentWatchers((change) => events.push(change))
  watchers.arm(a, 'A1')
  writeFileSync(a, 'A2', 'utf8')
  await vi.waitFor(
    () => {
      expect(events).toContainEqual(expect.objectContaining({ kind: 'content', filePath: a, content: 'A2' }))
    },
    { timeout: 5000 },
  )

  events.length = 0
  // 模拟写入完成后以新内容重置基线：自身写入不触发事件。
  watchers.arm(a, 'A2')
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(events).toEqual([])

  writeFileSync(a, 'A3', 'utf8')
  await vi.waitFor(
    () => {
      expect(events).toContainEqual(expect.objectContaining({ kind: 'content', filePath: a, content: 'A3' }))
    },
    { timeout: 5000 },
  )
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(events.filter((event) => event.filePath === a)).toHaveLength(1)
  watchers.unwatch(a)
})

test('dispose 停止所有文件监听并清理定时器', async () => {
  const { a, b } = setup()
  const events: ExternalChange[] = []
  const watchers = createDocumentWatchers((change) => events.push(change))
  watchers.arm(a, 'A1')
  watchers.arm(b, 'B1')

  watchers.dispose()
  writeFileSync(a, 'A2', 'utf8')
  writeFileSync(b, 'B2', 'utf8')
  await new Promise((resolve) => setTimeout(resolve, 400))
  expect(events).toEqual([])
})
