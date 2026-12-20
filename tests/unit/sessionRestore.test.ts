import { expect, test } from 'vitest'
import type { ReadDocumentResult } from '../../src/shared/ipc'
import { loadSessionDocuments } from '../../src/renderer/src/session/loadSessionDocuments'

const ok = (content: string): ReadDocumentResult => ({
  ok: true,
  content,
  encoding: 'utf8',
  lineEnding: 'lf',
})

test('并行读取且保持输入顺序，大小写不同的重复路径只读一次', async () => {
  const resolvers = new Map<string, (result: ReadDocumentResult) => void>()
  const calls: string[] = []
  const read = (filePath: string) =>
    new Promise<ReadDocumentResult>((resolve) => {
      calls.push(filePath)
      resolvers.set(filePath, resolve)
    })
  const pending = loadSessionDocuments(['D:\\a.md', 'D:\\B.md', 'd:\\A.MD', 'D:\\c.md'], read)
  expect(calls).toEqual(['D:\\a.md', 'D:\\B.md', 'D:\\c.md'])
  resolvers.get('D:\\c.md')!(ok('C'))
  resolvers.get('D:\\a.md')!(ok('A'))
  resolvers.get('D:\\B.md')!(ok('B'))
  await expect(pending).resolves.toEqual([
    { filePath: 'D:\\a.md', content: 'A', encoding: 'utf8', lineEnding: 'lf' },
    { filePath: 'D:\\B.md', content: 'B', encoding: 'utf8', lineEnding: 'lf' },
    { filePath: 'D:\\c.md', content: 'C', encoding: 'utf8', lineEnding: 'lf' },
  ])
})

test('失败结果、抛异常与空输入被跳过', async () => {
  const read = async (filePath: string): Promise<ReadDocumentResult> => {
    if (filePath.endsWith('bad.md')) return { ok: false, code: 'not-utf8', message: 'x' }
    if (filePath.endsWith('boom.md')) throw new Error('io')
    return ok(filePath)
  }
  await expect(loadSessionDocuments(['D:\\ok.md', 'D:\\bad.md', 'D:\\boom.md'], read)).resolves.toEqual([
    { filePath: 'D:\\ok.md', content: 'D:\\ok.md', encoding: 'utf8', lineEnding: 'lf' },
  ])
  await expect(loadSessionDocuments([], read)).resolves.toEqual([])
})
