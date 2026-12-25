import { expect, test } from 'vitest'
import {
  addRecentDocument,
  DEFAULT_SETTINGS,
  mergeSettings,
  normalizeVaultExpanded,
  normalizeWindowBounds,
  resolveExportDirectory,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  EDITOR_CONTENT_WIDTH_DEFAULT,
  EDITOR_CONTENT_WIDTH_MAX,
  EDITOR_CONTENT_WIDTH_MIN,
  clampEditorContentWidth,
  type Settings,
} from '../../src/shared/settings'

test('最近文件放在最前，去重，最多 10 项', () => {
  let s = DEFAULT_SETTINGS
  for (const n of Array.from({ length: 12 }, (_, i) => `D:\\${i}.md`)) s = addRecentDocument(s, n)
  s = addRecentDocument(s, 'D:\\5.md')
  expect(s.recentDocuments).toHaveLength(10)
  expect(s.recentDocuments[0]).toBe('D:\\5.md')
  expect(new Set(s.recentDocuments).size).toBe(10)
})

test('打开已有的最近文件时移到最前，其余顺序不变', () => {
  const s: Settings = { ...DEFAULT_SETTINGS, recentDocuments: ['D:\\a.md', 'D:\\b.md', 'D:\\c.md'] }
  expect(addRecentDocument(s, 'D:\\c.md').recentDocuments).toEqual(['D:\\c.md', 'D:\\a.md', 'D:\\b.md'])
})

test('原有列表中的重复项会被去掉', () => {
  const s: Settings = { ...DEFAULT_SETTINGS, recentDocuments: ['D:\\a.md', 'D:\\b.md', 'D:\\a.md', 'D:\\c.md'] }
  expect(addRecentDocument(s, 'D:\\d.md').recentDocuments).toEqual(['D:\\d.md', 'D:\\a.md', 'D:\\b.md', 'D:\\c.md'])
})

test('不会修改传入的设置或默认设置', () => {
  const s: Settings = { ...DEFAULT_SETTINGS, recentDocuments: ['D:\\a.md'] }
  const next = addRecentDocument(s, 'D:\\b.md')
  expect(s.recentDocuments).toEqual(['D:\\a.md'])
  expect(next.recentDocuments).not.toBe(s.recentDocuments)
  expect(DEFAULT_SETTINGS.recentDocuments).toEqual([])

  const copy = mergeSettings(DEFAULT_SETTINGS, null)
  expect(copy).toEqual(DEFAULT_SETTINGS)
  expect(copy).not.toBe(DEFAULT_SETTINGS)
  expect(copy.recentDocuments).not.toBe(DEFAULT_SETTINGS.recentDocuments)
})

test('合并设置时只接受字符串数组形式的 recentDocuments', () => {
  const s: Settings = { ...DEFAULT_SETTINGS, recentDocuments: ['D:\\a.md'] }
  const patch = ['D:\\b.md']
  const merged = mergeSettings(s, { recentDocuments: patch })
  expect(merged.recentDocuments).toEqual(['D:\\b.md'])
  expect(merged.recentDocuments).not.toBe(patch)
  expect(mergeSettings(s, { recentDocuments: 'D:\\b.md' }).recentDocuments).toEqual(['D:\\a.md'])
  expect(mergeSettings(s, { recentDocuments: ['D:\\b.md', 42] }).recentDocuments).toEqual(['D:\\a.md'])
  expect(mergeSettings(s, { recentDocuments: null }).recentDocuments).toEqual(['D:\\a.md'])
  expect(mergeSettings(s, { recentDocuments: undefined }).recentDocuments).toEqual(['D:\\a.md'])
  expect(mergeSettings(s, null).recentDocuments).toEqual(['D:\\a.md'])
  expect(mergeSettings(s, 'bad').recentDocuments).toEqual(['D:\\a.md'])
  expect(mergeSettings(s, []).recentDocuments).toEqual(['D:\\a.md'])
})

test('损坏的持久化内容回退到默认设置', () => {
  expect(mergeSettings(DEFAULT_SETTINGS, { recentDocuments: [1, 2] })).toEqual(DEFAULT_SETTINGS)
  expect(mergeSettings(DEFAULT_SETTINGS, { unknown: true })).toEqual(DEFAULT_SETTINGS)
  expect(mergeSettings(DEFAULT_SETTINGS, 'not json')).toEqual(DEFAULT_SETTINGS)
})

test('mergeSettings 校验新字段，非法值回退', () => {
  const base = { ...DEFAULT_SETTINGS, lastFolder: 'D:\\vault', autoSave: true }
  expect(mergeSettings(base, { lastFolder: 5, autoSave: 'no', lastFileByFolder: { a: 1 } })).toEqual(base)
  expect(mergeSettings(base, { autoSave: false, lastFolder: null })).toMatchObject({ autoSave: false, lastFolder: null })
})

test('合并设置校验 theme 与 fontSize', () => {
  const base = { ...DEFAULT_SETTINGS }
  expect(mergeSettings(base, { theme: 'dark', fontSize: 18 })).toMatchObject({ theme: 'dark', fontSize: 18 })
  expect(mergeSettings(base, { theme: 'system', fontSize: 12 })).toMatchObject({ theme: 'system', fontSize: 12 })
  expect(mergeSettings(base, { theme: 'blue', fontSize: 99 })).toMatchObject({ theme: 'light', fontSize: 16 })
  expect(mergeSettings(base, { theme: 1, fontSize: '18' })).toMatchObject({ theme: 'light', fontSize: 16 })
  expect(mergeSettings(base, { fontSize: 16.5 })).toMatchObject({ fontSize: 16 })
})

test('合并设置校验 sidebarVisible', () => {
  const base = { ...DEFAULT_SETTINGS }
  expect(DEFAULT_SETTINGS.sidebarVisible).toBe(true)
  expect(mergeSettings(base, { sidebarVisible: false })).toMatchObject({ sidebarVisible: false })
  expect(mergeSettings(base, { sidebarVisible: 'no' })).toMatchObject({ sidebarVisible: true })
})

test('合并设置校验 editorContentWidth（860–2400，默认 1600）', () => {
  const base = { ...DEFAULT_SETTINGS }
  expect(EDITOR_CONTENT_WIDTH_MIN).toBe(860)
  expect(EDITOR_CONTENT_WIDTH_MAX).toBe(2400)
  expect(EDITOR_CONTENT_WIDTH_DEFAULT).toBe(1600)
  expect(DEFAULT_SETTINGS.editorContentWidth).toBe(1600)
  expect(mergeSettings(base, { editorContentWidth: 1200 })).toMatchObject({ editorContentWidth: 1200 })
  expect(mergeSettings(base, { editorContentWidth: EDITOR_CONTENT_WIDTH_MIN })).toMatchObject({
    editorContentWidth: EDITOR_CONTENT_WIDTH_MIN,
  })
  expect(mergeSettings(base, { editorContentWidth: EDITOR_CONTENT_WIDTH_MAX })).toMatchObject({
    editorContentWidth: EDITOR_CONTENT_WIDTH_MAX,
  })
  expect(mergeSettings(base, { editorContentWidth: 859 })).toMatchObject({ editorContentWidth: 1600 })
  expect(mergeSettings(base, { editorContentWidth: 2401 })).toMatchObject({ editorContentWidth: 1600 })
  expect(mergeSettings(base, { editorContentWidth: 1200.5 })).toMatchObject({ editorContentWidth: 1600 })
  expect(mergeSettings(base, { editorContentWidth: '1200' })).toMatchObject({ editorContentWidth: 1600 })
  expect(clampEditorContentWidth(1000.4)).toBe(1000)
  expect(clampEditorContentWidth(Number.NaN)).toBe(1600)
})

test('合并设置校验 sidebarWidth', () => {
  const base = { ...DEFAULT_SETTINGS }
  expect(DEFAULT_SETTINGS.sidebarWidth).toBe(SIDEBAR_WIDTH_DEFAULT)
  expect(SIDEBAR_WIDTH_DEFAULT).toBe(240)
  expect(mergeSettings(base, { sidebarWidth: 320 })).toMatchObject({ sidebarWidth: 320 })
  expect(mergeSettings(base, { sidebarWidth: SIDEBAR_WIDTH_MIN })).toMatchObject({ sidebarWidth: SIDEBAR_WIDTH_MIN })
  expect(mergeSettings(base, { sidebarWidth: SIDEBAR_WIDTH_MAX })).toMatchObject({ sidebarWidth: SIDEBAR_WIDTH_MAX })
  expect(mergeSettings(base, { sidebarWidth: SIDEBAR_WIDTH_MIN - 1 })).toMatchObject({
    sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
  })
  expect(mergeSettings(base, { sidebarWidth: SIDEBAR_WIDTH_MAX + 1 })).toMatchObject({
    sidebarWidth: SIDEBAR_WIDTH_DEFAULT,
  })
  expect(mergeSettings(base, { sidebarWidth: '320' })).toMatchObject({ sidebarWidth: SIDEBAR_WIDTH_DEFAULT })
  expect(mergeSettings(base, { sidebarWidth: 200.5 })).toMatchObject({ sidebarWidth: SIDEBAR_WIDTH_DEFAULT })
  const custom: Settings = { ...base, sidebarWidth: 300 }
  expect(mergeSettings(custom, { sidebarWidth: 9999 })).toMatchObject({ sidebarWidth: 300 })
})

test('session 字段只接受合法值', () => {
  const base = DEFAULT_SETTINGS
  expect(mergeSettings(base, { session: { files: ['D:\\a.md'], activeFile: 'D:\\a.md' } }).session).toEqual({
    files: ['D:\\a.md'],
    activeFile: 'D:\\a.md',
    pinnedFiles: [],
  })
  expect(mergeSettings(base, { session: { files: ['D:\\a.md'], activeFile: null } }).session).toEqual({
    files: ['D:\\a.md'],
    activeFile: null,
    pinnedFiles: [],
  })
  expect(mergeSettings(base, { session: { files: ['D:\\a.md'], activeFile: 'D:\\b.md' } }).session).toBeNull()
  expect(mergeSettings(base, { session: { files: 'x', activeFile: null } }).session).toBeNull()
  expect(mergeSettings(base, { session: { files: [], activeFile: null } }).session).toBeNull()
})

test('session.pinnedFiles 可选、去重并过滤非字符串', () => {
  const base = DEFAULT_SETTINGS
  expect(
    mergeSettings(base, {
      session: { files: ['D:\\a.md'], activeFile: null, pinnedFiles: ['D:\\a.md', 'd:\\A.MD', 3] },
    }).session,
  ).toEqual({ files: ['D:\\a.md'], activeFile: null, pinnedFiles: ['D:\\a.md'] })
  expect(
    mergeSettings(base, { session: { files: ['D:\\a.md'], activeFile: null, pinnedFiles: 'x' } }).session,
  ).toEqual({ files: ['D:\\a.md'], activeFile: null, pinnedFiles: [] })
})

test('合并设置校验 autoSaveDelayMs、lineHeight、codeFontFamily 与 exportDirectory', () => {
  const base = { ...DEFAULT_SETTINGS }
  expect(DEFAULT_SETTINGS.autoSaveDelayMs).toBe(1000)
  expect(DEFAULT_SETTINGS.lineHeight).toBe(1.75)
  expect(DEFAULT_SETTINGS.codeFontFamily).toBe('Consolas')
  expect(DEFAULT_SETTINGS.exportDirectory).toBeNull()

  expect(mergeSettings(base, { autoSaveDelayMs: 500 }).autoSaveDelayMs).toBe(500)
  expect(mergeSettings(base, { autoSaveDelayMs: 300 }).autoSaveDelayMs).toBe(300)
  expect(mergeSettings(base, { autoSaveDelayMs: 100 }).autoSaveDelayMs).toBe(1000)
  expect(mergeSettings(base, { autoSaveDelayMs: 99999 }).autoSaveDelayMs).toBe(1000)
  expect(mergeSettings(base, { autoSaveDelayMs: 500.5 }).autoSaveDelayMs).toBe(1000)
  expect(mergeSettings(base, { autoSaveDelayMs: '500' }).autoSaveDelayMs).toBe(1000)

  expect(mergeSettings(base, { lineHeight: 2 }).lineHeight).toBe(2)
  expect(mergeSettings(base, { lineHeight: 1.2 }).lineHeight).toBe(1.2)
  expect(mergeSettings(base, { lineHeight: 1 }).lineHeight).toBe(1.75)
  expect(mergeSettings(base, { lineHeight: 3 }).lineHeight).toBe(1.75)
  expect(mergeSettings(base, { lineHeight: Number.NaN }).lineHeight).toBe(1.75)

  expect(mergeSettings(base, { codeFontFamily: 'Cascadia Code' }).codeFontFamily).toBe(
    'Cascadia Code',
  )
  expect(mergeSettings(base, { codeFontFamily: "  JetBrains Mono  " }).codeFontFamily).toBe(
    'JetBrains Mono',
  )
  expect(mergeSettings(base, { codeFontFamily: 'x;color:red' }).codeFontFamily).toBe('Consolas')
  expect(mergeSettings(base, { codeFontFamily: '' }).codeFontFamily).toBe('Consolas')
  expect(mergeSettings(base, { codeFontFamily: 5 }).codeFontFamily).toBe('Consolas')

  expect(mergeSettings(base, { exportDirectory: 'D:\\Exports' }).exportDirectory).toBe('D:\\Exports')
  expect(mergeSettings(base, { exportDirectory: null }).exportDirectory).toBeNull()
  expect(mergeSettings(base, { exportDirectory: 5 }).exportDirectory).toBeNull()
})

test('导出目录优先使用偏好设置，否则用文档所在目录', () => {
  expect(resolveExportDirectory(null, 'D:\\Notes\\a.md')).toBe('D:\\Notes')
  expect(resolveExportDirectory('E:\\Out', 'D:\\Notes\\a.md')).toBe('E:\\Out')
  expect(resolveExportDirectory(null, null)).toBeUndefined()
  expect(resolveExportDirectory('', 'D:\\Notes\\a.md')).toBe('D:\\Notes')
})

test('合并设置校验打印超时与后台标签保留数', () => {
  const base = { ...DEFAULT_SETTINGS }
  expect(DEFAULT_SETTINGS.printTimeoutMs).toBe(600000)
  expect(DEFAULT_SETTINGS.backgroundTabLimit).toBe(8)
  expect(mergeSettings(base, { printTimeoutMs: 120000 }).printTimeoutMs).toBe(120000)
  expect(mergeSettings(base, { printTimeoutMs: 1000 }).printTimeoutMs).toBe(600000)
  expect(mergeSettings(base, { printTimeoutMs: 1e9 }).printTimeoutMs).toBe(600000)
  expect(mergeSettings(base, { printTimeoutMs: 120000.5 }).printTimeoutMs).toBe(600000)
  expect(mergeSettings(base, { backgroundTabLimit: 16 }).backgroundTabLimit).toBe(16)
  expect(mergeSettings(base, { backgroundTabLimit: 1 }).backgroundTabLimit).toBe(8)
  expect(mergeSettings(base, { backgroundTabLimit: 33 }).backgroundTabLimit).toBe(8)
  expect(mergeSettings(base, { backgroundTabLimit: '16' }).backgroundTabLimit).toBe(8)
})

test('合并设置校验 windowBounds', () => {
  const base = { ...DEFAULT_SETTINGS }
  const bounds = { x: 10, y: 20, width: 800, height: 600, maximized: false }
  expect(mergeSettings(base, { windowBounds: bounds })).toMatchObject({ windowBounds: bounds })
  expect(mergeSettings({ ...base, windowBounds: bounds }, { windowBounds: null })).toMatchObject({ windowBounds: null })
  expect(
    mergeSettings(
      { ...base, windowBounds: bounds },
      { windowBounds: { x: 0, y: 0, width: 100, height: 100, maximized: false } },
    ),
  ).toMatchObject({ windowBounds: bounds })
  expect(
    mergeSettings(
      { ...base, windowBounds: bounds },
      { windowBounds: { x: 0.5, y: 0, width: 800, height: 600, maximized: false } },
    ),
  ).toMatchObject({ windowBounds: bounds })
  expect(normalizeWindowBounds(null)).toBeNull()
  expect(normalizeWindowBounds({ x: 0, y: 0, width: 400, height: 300, maximized: true, extra: 1 })).toEqual({
    x: 0,
    y: 0,
    width: 400,
    height: 300,
    maximized: true,
  })
})

test('vaultExpandedByFolder 默认空对象，校验字符串数组并去重', () => {
  expect(DEFAULT_SETTINGS.vaultExpandedByFolder).toEqual({})
  const base = DEFAULT_SETTINGS
  expect(mergeSettings(base, { vaultExpandedByFolder: { 'D:\\vault': ['a', 'a/b', 'a'] } }).vaultExpandedByFolder).toEqual({
    'D:\\vault': ['a', 'a/b'],
  })
  expect(mergeSettings(base, { vaultExpandedByFolder: { 'D:\\vault': 'a' } }).vaultExpandedByFolder).toEqual({})
  expect(mergeSettings(base, { vaultExpandedByFolder: { 'D:\\vault': ['a', 1] } }).vaultExpandedByFolder).toEqual({})
  expect(mergeSettings(base, { vaultExpandedByFolder: [] }).vaultExpandedByFolder).toEqual({})
  expect(mergeSettings(base, { vaultExpandedByFolder: null }).vaultExpandedByFolder).toEqual({})
  const custom = { ...base, vaultExpandedByFolder: { 'D:\\vault': ['a'] } }
  const merged = mergeSettings(custom, null)
  expect(merged.vaultExpandedByFolder).toEqual(custom.vaultExpandedByFolder)
  expect(merged.vaultExpandedByFolder['D:\\vault']).not.toBe(custom.vaultExpandedByFolder['D:\\vault'])
  expect(normalizeVaultExpanded({ x: ['b', 'b'], y: ['ok'], z: [2] })).toEqual({ x: ['b'], y: ['ok'] })
})
