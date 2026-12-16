import { expect, test } from 'vitest'
import {
  documentReducer,
  documentTitle,
  shouldConfirmClose,
  shouldSave,
  type DocumentAction,
  type DocumentState,
} from '../../src/renderer/src/state/documentStore'

const loaded = documentReducer({ kind: 'empty' }, { type: 'loaded', filePath: 'D:\\notes\\a.md', encoding: 'utf8', lineEnding: 'lf' })

test('新建的文档没有路径，且未修改', () => {
  expect(documentReducer({ kind: 'empty' }, { type: 'create' })).toMatchObject({ kind: 'doc', filePath: null, dirty: false })
})

test('载入后的文档不标记为已修改', () => {
  expect(loaded).toMatchObject({ filePath: 'D:\\notes\\a.md', dirty: false })
})

test('未修改的文档不需要保存', () => {
  expect(shouldSave(loaded)).toBe(false)
})

test('修改后需要保存，保存成功后不再需要', () => {
  const edited = documentReducer(loaded, { type: 'edited' })
  expect(shouldSave(edited)).toBe(true)
  const saved = documentReducer(edited, { type: 'saveSucceeded', filePath: 'D:\\notes\\a.md', encoding: 'utf8', lineEnding: 'lf' })
  expect(shouldSave(saved)).toBe(false)
})

test('保存失败时仍然标记为已修改并记录错误信息', () => {
  const failed = documentReducer(documentReducer(loaded, { type: 'edited' }), { type: 'saveFailed', message: '拒绝访问' })
  expect(failed).toMatchObject({ dirty: true, saveError: '拒绝访问' })
  expect(shouldSave(failed)).toBe(true)
})

test('未命名文档首次保存后获得路径', () => {
  const created = documentReducer({ kind: 'empty' }, { type: 'create' })
  const saved = documentReducer(created, { type: 'saveSucceeded', filePath: 'D:\\新.md', encoding: 'utf8', lineEnding: 'lf' })
  expect(saved).toMatchObject({ filePath: 'D:\\新.md', dirty: false })
})

test('有未保存修改时关闭前需要确认，否则不需要', () => {
  expect(shouldConfirmClose(loaded)).toBe(false)
  expect(shouldConfirmClose(documentReducer(loaded, { type: 'edited' }))).toBe(true)
  expect(shouldConfirmClose({ kind: 'empty' })).toBe(false)
})

test('窗口标题反映文件名和未保存状态', () => {
  expect(documentTitle({ kind: 'empty' })).toBe('Hypora')
  expect(documentTitle(loaded)).toBe('a - Hypora')
  expect(documentTitle(documentReducer(loaded, { type: 'edited' }))).toBe('a * - Hypora')
  expect(documentTitle(documentReducer({ kind: 'empty' }, { type: 'create' }))).toBe('未命名 - Hypora')
})

test('载入文档时保留编码与换行风格，且无保存错误', () => {
  expect(
    documentReducer(
      { kind: 'empty' },
      { type: 'loaded', filePath: 'D:\\notes\\a.md', encoding: 'utf8-bom', lineEnding: 'crlf' },
    ),
  ).toEqual({
    kind: 'doc',
    filePath: 'D:\\notes\\a.md',
    dirty: false,
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    saveError: null,
  })
})

test('新建文档使用默认编码与换行风格', () => {
  expect(documentReducer({ kind: 'empty' }, { type: 'create' })).toEqual({
    kind: 'doc',
    filePath: null,
    dirty: false,
    encoding: 'utf8',
    lineEnding: 'lf',
    saveError: null,
  })
})

test('保存成功后清除保存错误并更新编码与换行风格', () => {
  const failed = documentReducer(documentReducer(loaded, { type: 'edited' }), { type: 'saveFailed', message: '拒绝访问' })
  const saved = documentReducer(failed, {
    type: 'saveSucceeded',
    filePath: 'D:\\notes\\b.md',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
  })
  expect(saved).toEqual({
    kind: 'doc',
    filePath: 'D:\\notes\\b.md',
    dirty: false,
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    saveError: null,
  })
})

test('关闭文档后回到空状态', () => {
  expect(documentReducer(loaded, { type: 'closed' })).toEqual({ kind: 'empty' })
  expect(documentReducer({ kind: 'empty' }, { type: 'closed' })).toEqual({ kind: 'empty' })
})

test('空状态下对无效动作保持不变', () => {
  const empty: DocumentState = { kind: 'empty' }
  expect(documentReducer(empty, { type: 'edited' })).toEqual({ kind: 'empty' })
  expect(
    documentReducer(empty, {
      type: 'saveSucceeded',
      filePath: 'D:\\notes\\a.md',
      encoding: 'utf8',
      lineEnding: 'lf',
    }),
  ).toEqual({ kind: 'empty' })
  expect(documentReducer(empty, { type: 'saveFailed', message: '错误' })).toEqual({ kind: 'empty' })
})

test('未命名文档未修改与已修改时的标题', () => {
  const created = documentReducer({ kind: 'empty' }, { type: 'create' })
  expect(documentTitle(created)).toBe('未命名 - Hypora')
  expect(documentTitle(documentReducer(created, { type: 'edited' }))).toBe('未命名 * - Hypora')
})

test('标题兼容正斜杠分隔符且去掉 .md 扩展名', () => {
  const doc = (filePath: string): DocumentState => ({
    kind: 'doc',
    filePath,
    dirty: false,
    encoding: 'utf8',
    lineEnding: 'lf',
    saveError: null,
  })
  expect(documentTitle(doc('D:/notes/a.md'))).toBe('a - Hypora')
  expect(documentTitle(doc('D:\\notes\\sub\\a.md'))).toBe('a - Hypora')
  expect(documentTitle(doc('/home/user/notes/a.md'))).toBe('a - Hypora')
  expect(documentTitle(doc('D:\\notes\\A.MD'))).toBe('A - Hypora')
})

test('没有 .md 扩展名的文件显示完整文件名', () => {
  const doc = (filePath: string): DocumentState => ({
    kind: 'doc',
    filePath,
    dirty: false,
    encoding: 'utf8',
    lineEnding: 'lf',
    saveError: null,
  })
  expect(documentTitle(doc('D:\\notes\\README'))).toBe('README - Hypora')
  expect(documentTitle(doc('D:\\notes\\笔记.txt'))).toBe('笔记.txt - Hypora')
})

test('动作中的未知字段不会泄漏到状态中', () => {
  const created = documentReducer(
    { kind: 'empty' },
    { type: 'create', filePath: 'D:\\leak.md', dirty: true, saveError: 'leak' } as unknown as DocumentAction,
  )
  expect(Object.keys(created).sort()).toEqual(['dirty', 'encoding', 'filePath', 'kind', 'lineEnding', 'saveError'])
  expect(created).toEqual({
    kind: 'doc',
    filePath: null,
    dirty: false,
    encoding: 'utf8',
    lineEnding: 'lf',
    saveError: null,
  })

  const loadedWithExtra = documentReducer(
    { kind: 'empty' },
    {
      type: 'loaded',
      filePath: 'D:\\notes\\a.md',
      encoding: 'utf8',
      lineEnding: 'lf',
      dirty: true,
      extra: 'nope',
    } as unknown as DocumentAction,
  )
  expect(loadedWithExtra).toEqual({
    kind: 'doc',
    filePath: 'D:\\notes\\a.md',
    dirty: false,
    encoding: 'utf8',
    lineEnding: 'lf',
    saveError: null,
  })

  const edited = documentReducer(
    loadedWithExtra,
    { type: 'edited', dirty: false, saveError: 'leak' } as unknown as DocumentAction,
  )
  expect(edited).toEqual({
    kind: 'doc',
    filePath: 'D:\\notes\\a.md',
    dirty: true,
    encoding: 'utf8',
    lineEnding: 'lf',
    saveError: null,
  })
})

test('状态迁移返回新对象且不修改原状态', () => {
  const created = documentReducer({ kind: 'empty' }, { type: 'create' })
  const edited = documentReducer(created, { type: 'edited' })
  expect(edited).not.toBe(created)
  expect(created).toEqual({
    kind: 'doc',
    filePath: null,
    dirty: false,
    encoding: 'utf8',
    lineEnding: 'lf',
    saveError: null,
  })
  const failed = documentReducer(edited, { type: 'saveFailed', message: '磁盘已满' })
  expect(failed).not.toBe(edited)
  expect(edited).not.toHaveProperty('saveError', '磁盘已满')
})

test('保存失败不会把未修改的文档标记为已修改', () => {
  const failed = documentReducer(loaded, { type: 'saveFailed', message: '拒绝访问' })
  expect(failed).toEqual({
    kind: 'doc',
    filePath: 'D:\\notes\\a.md',
    dirty: false,
    encoding: 'utf8',
    lineEnding: 'lf',
    saveError: '拒绝访问',
  })
  expect(shouldSave(failed)).toBe(false)
  expect(shouldConfirmClose(failed)).toBe(false)
})

test('shouldSave 与 shouldConfirmClose 仅对已修改文档为真', () => {
  expect(shouldSave({ kind: 'empty' })).toBe(false)
  expect(shouldConfirmClose({ kind: 'empty' })).toBe(false)
  const created = documentReducer({ kind: 'empty' }, { type: 'create' })
  expect(shouldSave(created)).toBe(false)
  expect(shouldConfirmClose(created)).toBe(false)
  const dirtyCreated = documentReducer(created, { type: 'edited' })
  expect(shouldSave(dirtyCreated)).toBe(true)
  expect(shouldConfirmClose(dirtyCreated)).toBe(true)
})

test('recovered 动作把文档标记为未保存并保留文件身份', () => {
  const named = documentReducer({ kind: 'empty' }, {
    type: 'recovered',
    filePath: 'D:\\notes\\a.md',
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
  })
  expect(named).toEqual({
    kind: 'doc',
    filePath: 'D:\\notes\\a.md',
    dirty: true,
    encoding: 'utf8-bom',
    lineEnding: 'crlf',
    saveError: null,
  })
  const untitled = documentReducer({ kind: 'empty' }, {
    type: 'recovered',
    filePath: null,
    encoding: 'utf8',
    lineEnding: 'lf',
  })
  expect(untitled).toMatchObject({ kind: 'doc', filePath: null, dirty: true })
})
