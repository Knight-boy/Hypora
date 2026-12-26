import { expect, test } from 'vitest'
import type { ExternalChange } from '../../src/shared/ipc'
import {
  activeTabOf,
  anyDirty,
  sessionFromState,
  tabForPath,
  tabsReducer,
  tabsTitle,
  type Tab,
  type TabsState,
} from '../../src/renderer/src/state/tabsStore'

function makeTab(overrides: Partial<Tab> = {}): Tab {
  return {
    id: 't1',
    filePath: 'D:\\notes\\a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    dirty: false,
    saveError: null,
    markdown: 'A',
    savedMarkdown: 'A',
    diskBaseline: 'A',
    editorKey: 1,
    scrollTop: 0,
    selection: null,
    externalChange: null,
    untitledRecoveryId: null,
    fileRecoverySourceId: null,
    fileRecoverySourceRevision: 0,
    pinned: false,
    ...overrides,
  }
}

const empty: TabsState = { kind: 'empty' }
const external: ExternalChange = {
  kind: 'content',
  filePath: 'D:\\notes\\a.md',
  content: 'EXTERNAL',
  encoding: 'utf8',
  lineEnding: 'lf',
}

function opened(...tabs: Tab[]): TabsState {
  let state: TabsState = empty
  for (const tab of tabs) state = tabsReducer(state, { type: 'open', tab })
  return state
}

test('relocate 只更新指定标签的路径，不改变内容与脏标记', () => {
  const tab = makeTab({ id: 'a', dirty: true, markdown: 'EDIT', savedMarkdown: 'A', externalChange: external })
  const state = opened(tab, makeTab({ id: 'b', filePath: 'D:\\notes\\b.md' }))
  const next = tabsReducer(state, { type: 'relocate', id: 'a', filePath: 'D:\\notes\\renamed.md' })
  if (next.kind !== 'tabs') throw new Error('expected tabs')
  expect(next.tabs[0]).toMatchObject({
    filePath: 'D:\\notes\\renamed.md',
    dirty: true,
    markdown: 'EDIT',
    savedMarkdown: 'A',
    externalChange: external,
  })
  expect(next.tabs[1].filePath).toBe('D:\\notes\\b.md')
  expect(tabsReducer(next, { type: 'relocate', id: 'missing', filePath: 'D:\\x.md' })).toBe(next)
})

test('open 追加并激活，restore 设置整组标签与当前标签', () => {
  const state = opened(makeTab({ id: 'a' }), makeTab({ id: 'b' }))
  expect(state.kind).toBe('tabs')
  if (state.kind !== 'tabs') return
  expect(state.tabs.map((tab) => tab.id)).toEqual(['a', 'b'])
  expect(state.activeId).toBe('b')

  const restored = tabsReducer(empty, { type: 'restore', tabs: [makeTab({ id: 'x' }), makeTab({ id: 'y' })], activeId: 'x' })
  expect(restored.kind).toBe('tabs')
  if (restored.kind !== 'tabs') return
  expect(restored.tabs.map((tab) => tab.id)).toEqual(['x', 'y'])
  expect(restored.activeId).toBe('x')
})

test('activate 切换标签，不存在的 id 不改变状态', () => {
  const state = opened(makeTab({ id: 'a' }), makeTab({ id: 'b' }))
  const activated = tabsReducer(state, { type: 'activate', id: 'a' })
  expect(activeTabOf(activated)?.id).toBe('a')
  expect(tabsReducer(state, { type: 'activate', id: 'missing' })).toBe(state)
  expect(tabsReducer(empty, { type: 'activate', id: 'a' })).toBe(empty)
})

test('close 关闭当前标签激活右邻，没有右邻激活左邻', () => {
  const three = opened(makeTab({ id: 'a' }), makeTab({ id: 'b' }), makeTab({ id: 'c' }))
  const activeB = tabsReducer(three, { type: 'activate', id: 'b' })
  const closedB = tabsReducer(activeB, { type: 'close', id: 'b' })
  expect(activeTabOf(closedB)?.id).toBe('c')
  if (closedB.kind === 'tabs') expect(closedB.tabs.map((tab) => tab.id)).toEqual(['a', 'c'])

  const activeC = tabsReducer(three, { type: 'activate', id: 'c' })
  const closedC = tabsReducer(activeC, { type: 'close', id: 'c' })
  expect(activeTabOf(closedC)?.id).toBe('b')
})

test('close 关闭非当前标签不改变当前标签，关最后一个回到空态', () => {
  const three = opened(makeTab({ id: 'a' }), makeTab({ id: 'b' }), makeTab({ id: 'c' }))
  const closedOther = tabsReducer(three, { type: 'close', id: 'a' })
  expect(activeTabOf(closedOther)?.id).toBe('c')
  expect(tabsReducer(three, { type: 'close', id: 'missing' })).toBe(three)
  expect(tabsReducer(opened(makeTab({ id: 'only' })), { type: 'close', id: 'only' })).toEqual({ kind: 'empty' })
  expect(tabsReducer(empty, { type: 'close', id: 'a' })).toBe(empty)
})

test('edit 标脏当前标签，saveFailed 记录错误且保持脏，saveSucceeded 清除脏与错误并更新元数据', () => {
  const state = opened(makeTab(), makeTab({ id: 't2', filePath: 'D:\\notes\\b.md' }))
  const active = tabsReducer(state, { type: 'activate', id: 't1' })
  const edited = tabsReducer(active, { type: 'edit' })
  expect(activeTabOf(edited)).toMatchObject({ id: 't1', dirty: true })
  if (edited.kind === 'tabs') expect(edited.tabs[1].dirty).toBe(false)

  const failed = tabsReducer(edited, { type: 'saveFailed', id: 't1', message: '拒绝访问' })
  expect(activeTabOf(failed)).toMatchObject({ dirty: true, saveError: '拒绝访问' })

  const saved = tabsReducer(failed, {
    type: 'saveSucceeded',
    id: 't1',
    filePath: 'D:\\notes\\new.md',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    markdown: 'NEW',
    savedFileRecoverySourceId: null,
    savedFileRecoverySourceRevision: 0,
  })
  expect(activeTabOf(saved)).toMatchObject({
    id: 't1',
    filePath: 'D:\\notes\\new.md',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    dirty: false,
    saveError: null,
    markdown: 'NEW',
    savedMarkdown: 'NEW',
    diskBaseline: 'NEW',
  })
  expect(tabsReducer(saved, { type: 'edit' })).not.toBe(saved)
})

test('saveSucceeded 带 keepContent 时保留写入期间的新内容并保持脏', () => {
  const state = opened(makeTab({ id: 't1', dirty: true, markdown: 'NEWER', savedMarkdown: 'OLD' }))
  const saved = tabsReducer(state, {
    type: 'saveSucceeded',
    id: 't1',
    filePath: 'D:\\notes\\a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    markdown: 'WRITTEN',
    keepContent: true,
    savedFileRecoverySourceId: null,
    savedFileRecoverySourceRevision: 0,
  })
  expect(activeTabOf(saved)).toMatchObject({
    dirty: true,
    markdown: 'NEWER',
    savedMarkdown: 'WRITTEN',
    diskBaseline: 'WRITTEN',
  })
  const settled = tabsReducer(state, {
    type: 'saveSucceeded',
    id: 't1',
    filePath: 'D:\\notes\\a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    markdown: 'NEWER',
    keepContent: true,
    savedFileRecoverySourceId: null,
    savedFileRecoverySourceRevision: 0,
  })
  expect(activeTabOf(settled)?.dirty).toBe(false)
})

test('snapshot 只改内容与滚动位置，replaceContent 清空外部修改与保存错误', () => {
  const state = tabsReducer(opened(makeTab({ externalChange: external, saveError: '错误' })), {
    type: 'snapshot',
    id: 't1',
    markdown: 'EDITED',
    scrollTop: 120,
  })
  expect(activeTabOf(state)).toMatchObject({
    markdown: 'EDITED',
    scrollTop: 120,
    externalChange: external,
    saveError: '错误',
    dirty: false,
  })

  const replaced = tabsReducer(state, {
    type: 'replaceContent',
    id: 't1',
    markdown: 'DISK',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    dirty: true,
    editorKey: 7,
    savedMarkdown: 'DISK',
    diskBaseline: 'DISK',
  })
  expect(activeTabOf(replaced)).toMatchObject({
    markdown: 'DISK',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    dirty: true,
    editorKey: 7,
    savedMarkdown: 'DISK',
    diskBaseline: 'DISK',
    externalChange: null,
    saveError: null,
  })

  const kept = tabsReducer(
    tabsReducer(opened(makeTab()), { type: 'setExternal', id: 't1', change: external }),
    { type: 'keepLocal', id: 't1', diskBaseline: 'EXTERNAL' },
  )
  expect(activeTabOf(kept)).toMatchObject({ diskBaseline: 'EXTERNAL', externalChange: null })
})

test('snapshot 可选更新选区，缺省时保留；replaceContent 清空选区', () => {
  const initial = opened(makeTab({ selection: { anchor: 1, head: 3 } }))
  const kept = tabsReducer(initial, { type: 'snapshot', id: 't1', markdown: 'B', scrollTop: 5 })
  expect(activeTabOf(kept)?.selection).toEqual({ anchor: 1, head: 3 })
  const moved = tabsReducer(kept, {
    type: 'snapshot',
    id: 't1',
    markdown: 'B',
    scrollTop: 5,
    selection: { anchor: 4, head: 4 },
  })
  expect(activeTabOf(moved)?.selection).toEqual({ anchor: 4, head: 4 })
  const cleared = tabsReducer(moved, {
    type: 'snapshot',
    id: 't1',
    markdown: 'B',
    scrollTop: 5,
    selection: null,
  })
  expect(activeTabOf(cleared)?.selection).toBeNull()
  const replaced = tabsReducer(moved, {
    type: 'replaceContent',
    id: 't1',
    markdown: 'DISK',
    encoding: 'utf8',
    lineEnding: 'lf',
    dirty: false,
    editorKey: 8,
    savedMarkdown: 'DISK',
    diskBaseline: 'DISK',
  })
  expect(activeTabOf(replaced)?.selection).toBeNull()
})

test('setExternal、setUntitledRecoveryId、setSaveError 更新指定标签', () => {
  let state = opened(makeTab())
  state = tabsReducer(state, { type: 'setExternal', id: 't1', change: external })
  expect(activeTabOf(state)?.externalChange).toEqual(external)
  state = tabsReducer(state, { type: 'setExternal', id: 't1', change: null })
  expect(activeTabOf(state)?.externalChange).toBeNull()
  state = tabsReducer(state, { type: 'setUntitledRecoveryId', id: 't1', untitledRecoveryId: 'u1' })
  expect(activeTabOf(state)?.untitledRecoveryId).toBe('u1')
  state = tabsReducer(state, { type: 'setSaveError', id: 't1', message: '错误' })
  expect(activeTabOf(state)?.saveError).toBe('错误')
  expect(tabsReducer(state, { type: 'setSaveError', id: 't1', message: null })).not.toBe(state)
  expect(activeTabOf(tabsReducer(state, { type: 'setSaveError', id: 'missing', message: 'x' }))).toBe(
    activeTabOf(state),
  )
})

test('文件恢复来源 ID 随 replaceContent 设置，保存与重命名后清空', () => {
  let state = opened(makeTab({ id: 't1', dirty: true }))
  state = tabsReducer(state, {
    type: 'replaceContent',
    id: 't1',
    markdown: 'RECOVERED',
    encoding: 'utf8',
    lineEnding: 'lf',
    dirty: true,
    editorKey: 2,
    savedMarkdown: 'OLD',
    diskBaseline: 'OLD',
    fileRecoverySourceId: 'recovery-a',
  })
  expect(activeTabOf(state)?.fileRecoverySourceId).toBe('recovery-a')

  const preserved = tabsReducer(state, {
    type: 'replaceContent',
    id: 't1',
    markdown: 'VERSION',
    encoding: 'utf8',
    lineEnding: 'lf',
    dirty: true,
    editorKey: 3,
    savedMarkdown: 'OLD',
    diskBaseline: 'OLD',
  })
  expect(activeTabOf(preserved)?.fileRecoverySourceId).toBe('recovery-a')

  const saved = tabsReducer(state, {
    type: 'saveSucceeded',
    id: 't1',
    filePath: 'D:\\notes\\a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    markdown: 'RECOVERED',
    savedFileRecoverySourceId: 'recovery-a',
    savedFileRecoverySourceRevision: 1,
  })
  expect(activeTabOf(saved)?.fileRecoverySourceId).toBeNull()

  const relocated = tabsReducer(state, { type: 'relocate', id: 't1', filePath: 'D:\\notes\\b.md' })
  expect(activeTabOf(relocated)?.fileRecoverySourceId).toBeNull()
})

test('保存完成时标签已切换到新的恢复来源，旧保存不会清掉新来源跟踪', () => {
  const state = opened(makeTab({ id: 't1', dirty: true, fileRecoverySourceId: 'recovery-new' }))
  const completed = tabsReducer(state, {
    type: 'saveSucceeded',
    id: 't1',
    filePath: 'D:\\notes\\a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    markdown: 'PREVIOUS_SAVE',
    savedFileRecoverySourceId: null,
    savedFileRecoverySourceRevision: 0,
  })
  expect(activeTabOf(completed)?.fileRecoverySourceId).toBe('recovery-new')
})

test('恢复来源先切走后切回同一 ID 时，旧保存按修订号识别变化并保留来源', () => {
  let state = opened(
    makeTab({
      id: 't1',
      dirty: true,
      fileRecoverySourceId: 'recovery-a',
      fileRecoverySourceRevision: 0,
    }),
  )
  state = tabsReducer(state, {
    type: 'replaceContent',
    id: 't1',
    markdown: 'B',
    encoding: 'utf8',
    lineEnding: 'lf',
    dirty: true,
    editorKey: 2,
    savedMarkdown: 'OLD',
    diskBaseline: 'OLD',
    fileRecoverySourceId: 'recovery-b',
  })
  expect(activeTabOf(state)?.fileRecoverySourceRevision).toBe(1)
  state = tabsReducer(state, {
    type: 'replaceContent',
    id: 't1',
    markdown: 'A',
    encoding: 'utf8',
    lineEnding: 'lf',
    dirty: true,
    editorKey: 3,
    savedMarkdown: 'OLD',
    diskBaseline: 'OLD',
    fileRecoverySourceId: 'recovery-a',
  })
  expect(activeTabOf(state)).toMatchObject({
    fileRecoverySourceId: 'recovery-a',
    fileRecoverySourceRevision: 2,
  })
  const completed = tabsReducer(state, {
    type: 'saveSucceeded',
    id: 't1',
    filePath: 'D:\\notes\\a.md',
    encoding: 'utf8',
    lineEnding: 'lf',
    markdown: 'NEWER_SAVE',
    savedFileRecoverySourceId: 'recovery-a',
    savedFileRecoverySourceRevision: 0,
  })
  expect(activeTabOf(completed)).toMatchObject({
    fileRecoverySourceId: 'recovery-a',
    fileRecoverySourceRevision: 2,
  })
})

test('tabForPath 忽略大小写，未找到返回 null', () => {
  const state = opened(makeTab({ filePath: 'D:\\Notes\\A.md' }), makeTab({ id: 't2', filePath: null }))
  expect(tabForPath(state, 'd:\\notes\\a.md')?.id).toBe('t1')
  expect(tabForPath(state, 'D:\\notes\\b.md')).toBeNull()
  expect(tabForPath(state, '')).toBeNull()
})

test('sessionFromState 跳过未命名标签，activeFile 为当前标签路径或 null', () => {
  const state = opened(
    makeTab({ id: 'a', filePath: 'D:\\a.md' }),
    makeTab({ id: 'u', filePath: null }),
    makeTab({ id: 'b', filePath: 'D:\\b.md' }),
  )
  expect(sessionFromState(state)).toEqual({
    files: ['D:\\a.md', 'D:\\b.md'],
    activeFile: 'D:\\b.md',
    pinnedFiles: [],
  })
  const onUntitled = tabsReducer(state, { type: 'activate', id: 'u' })
  expect(sessionFromState(onUntitled)).toEqual({
    files: ['D:\\a.md', 'D:\\b.md'],
    activeFile: null,
    pinnedFiles: [],
  })
  expect(sessionFromState(opened(makeTab({ id: 'u', filePath: null })))).toBeNull()
  expect(sessionFromState(empty)).toBeNull()
})

test('move 重排标签，固定标签始终在前', () => {
  const state = opened(makeTab({ id: 'a' }), makeTab({ id: 'b' }), makeTab({ id: 'c' }))
  const moved = tabsReducer(state, { type: 'move', id: 'c', toIndex: 0 })
  if (moved.kind !== 'tabs') throw new Error('expected tabs')
  expect(moved.tabs.map((t) => t.id)).toEqual(['c', 'a', 'b'])

  const pinned = tabsReducer(moved, { type: 'setPinned', id: 'b', pinned: true })
  if (pinned.kind !== 'tabs') throw new Error('expected tabs')
  expect(pinned.tabs.map((t) => t.id)).toEqual(['b', 'c', 'a'])

  const cross = tabsReducer(pinned, { type: 'move', id: 'a', toIndex: 0 })
  if (cross.kind !== 'tabs') throw new Error('expected tabs')
  // 跨组移动仍被规范化为“固定在前”；具体插入位置按请求执行。
  expect(cross.tabs.map((t) => t.id)).toEqual(['b', 'a', 'c'])

  const clamped = tabsReducer(state, { type: 'move', id: 'a', toIndex: 99 })
  if (clamped.kind !== 'tabs') throw new Error('expected tabs')
  expect(clamped.tabs.map((t) => t.id)).toEqual(['b', 'c', 'a'])
  expect(tabsReducer(state, { type: 'move', id: 'missing', toIndex: 0 })).toBe(state)
  expect(tabsReducer(pinned, { type: 'setPinned', id: 'b', pinned: true })).toBe(pinned)
})

test('取消固定后回到未固定组的最前', () => {
  let state = opened(makeTab({ id: 'a' }), makeTab({ id: 'b' }), makeTab({ id: 'c' }))
  state = tabsReducer(state, { type: 'setPinned', id: 'b', pinned: true })
  state = tabsReducer(state, { type: 'setPinned', id: 'c', pinned: true })
  if (state.kind !== 'tabs') throw new Error('expected tabs')
  expect(state.tabs.map((t) => t.id)).toEqual(['b', 'c', 'a'])
  const unpinned = tabsReducer(state, { type: 'setPinned', id: 'b', pinned: false })
  if (unpinned.kind !== 'tabs') throw new Error('expected tabs')
  expect(unpinned.tabs.map((t) => t.id)).toEqual(['c', 'b', 'a'])
})

test('sessionFromState 记录固定标签的文件路径', () => {
  const state = opened(
    makeTab({ id: 'a', filePath: 'D:\\a.md', pinned: true }),
    makeTab({ id: 'b', filePath: 'D:\\b.md' }),
  )
  expect(sessionFromState(state)).toEqual({
    files: ['D:\\a.md', 'D:\\b.md'],
    activeFile: 'D:\\b.md',
    pinnedFiles: ['D:\\a.md'],
  })
})

test('tabsTitle 与 anyDirty', () => {
  expect(tabsTitle(empty)).toBe('Hypora')
  expect(anyDirty(empty)).toBe(false)
  const named = opened(makeTab({ filePath: 'D:\\notes\\a.md' }))
  expect(tabsTitle(named)).toBe('a - Hypora')
  expect(anyDirty(named)).toBe(false)
  const dirty = tabsReducer(named, { type: 'edit' })
  expect(tabsTitle(dirty)).toBe('a * - Hypora')
  expect(anyDirty(dirty)).toBe(true)
  expect(tabsTitle(opened(makeTab({ filePath: null })))).toBe('未命名 - Hypora')
  expect(tabsTitle(tabsReducer(opened(makeTab({ filePath: null })), { type: 'edit' }))).toBe('未命名 * - Hypora')

  const restored = tabsReducer(empty, {
    type: 'restore',
    tabs: [makeTab({ id: 'a', dirty: false }), makeTab({ id: 'b', filePath: null })],
    activeId: 'b',
  })
  expect(tabsTitle(restored)).toBe('未命名 - Hypora')
  expect(sessionFromState(restored)).toEqual({
    files: ['D:\\notes\\a.md'],
    activeFile: null,
    pinnedFiles: [],
  })
})
