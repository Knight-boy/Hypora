import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { readDocumentFile, writeDocumentFile } from '../../src/main/lib/documentFile'

let dir: string

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(tmpdir(), 'hypora-doc-'))
})

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

test('写入后读回，路径含中文和空格', async () => {
  const file = path.join(dir, '我的 笔记.md')
  await writeDocumentFile(file, '# 标题\n', { encoding: 'utf8', lineEnding: 'lf' })
  expect(await readDocumentFile(file)).toEqual({ ok: true, content: '# 标题\n', encoding: 'utf8', lineEnding: 'lf' })
})

test('读回带 BOM 和 CRLF 的文件时，还原编码和换行风格', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('a\r\nb\r\n', 'utf8')]))
  expect(await readDocumentFile(file)).toEqual({ ok: true, content: 'a\nb\n', encoding: 'utf8-bom', lineEnding: 'crlf' })
})

test('读回末尾没有换行符的文件', async () => {
  const file = path.join(dir, 'no-newline.md')
  await fs.writeFile(file, '最后一行', 'utf8')
  expect(await readDocumentFile(file)).toMatchObject({ ok: true, content: '最后一行' })
})

test('文件不存在时返回 not-found', async () => {
  expect(await readDocumentFile(path.join(dir, 'missing.md'))).toMatchObject({ ok: false, code: 'not-found' })
})

test('非 UTF-8 文件返回 not-utf8', async () => {
  const file = path.join(dir, 'gbk.md')
  await fs.writeFile(file, Buffer.from([0xd6, 0xd0, 0xce, 0xc4]))
  expect(await readDocumentFile(file)).toMatchObject({ ok: false, code: 'not-utf8' })
})

test('期望内容与磁盘一致时正常写入', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, '旧内容', 'utf8')
  const result = await writeDocumentFile(file, '新内容', { encoding: 'utf8', lineEnding: 'lf' }, '旧内容')
  expect(result).toEqual({ ok: true, content: '新内容' })
  expect(await fs.readFile(file, 'utf8')).toBe('新内容')
})

test('磁盘内容与期望不一致时返回 conflict 且不覆盖', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, '外部内容', 'utf8')
  const result = await writeDocumentFile(file, '本地内容', { encoding: 'utf8', lineEnding: 'lf' }, '旧内容')
  expect(result).toMatchObject({
    ok: false,
    code: 'conflict',
    disk: { content: '外部内容', encoding: 'utf8', lineEnding: 'lf' },
  })
  expect(await fs.readFile(file, 'utf8')).toBe('外部内容')
  expect((await fs.readdir(dir)).filter((name) => name.includes('.hypora-tmp-'))).toEqual([])
})

test('文件不存在时允许按期望基线创建', async () => {
  const file = path.join(dir, 'new.md')
  const result = await writeDocumentFile(file, '新内容', { encoding: 'utf8', lineEnding: 'lf' }, '任意旧内容')
  expect(result).toEqual({ ok: true, content: '新内容' })
})

test('磁盘文件不是 UTF-8 时返回 conflict 且不覆盖', async () => {
  const file = path.join(dir, 'gbk.md')
  const original = Buffer.from([0xd6, 0xd0, 0xce, 0xc4])
  await fs.writeFile(file, original)
  const result = await writeDocumentFile(file, '本地内容', { encoding: 'utf8', lineEnding: 'lf' }, '旧内容')
  expect(result).toMatchObject({ ok: false, code: 'conflict', disk: null })
  expect(await fs.readFile(file)).toEqual(original)
})

test('替换前把磁盘旧内容交给备份回调', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, '旧内容', 'utf8')
  const seen: Array<{ content: string; encoding: string; lineEnding: string }> = []
  const result = await writeDocumentFile(
    file,
    '新内容',
    { encoding: 'utf8', lineEnding: 'lf' },
    '旧内容',
    async (previous) => {
      seen.push(previous)
    },
  )
  expect(result).toEqual({ ok: true, content: '新内容' })
  expect(seen).toEqual([{ content: '旧内容', encoding: 'utf8', lineEnding: 'lf' }])
})

test('备份回调失败不阻塞保存', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, '旧内容', 'utf8')
  const result = await writeDocumentFile(
    file,
    '新内容',
    { encoding: 'utf8', lineEnding: 'lf' },
    '旧内容',
    async () => {
      throw new Error('backup failed')
    },
  )
  expect(result).toEqual({ ok: true, content: '新内容' })
  expect(await fs.readFile(file, 'utf8')).toBe('新内容')
})

test('写入失败时返回 io 错误而不是抛出异常', async () => {
  const result = await writeDocumentFile(path.join(dir, 'no-such-dir', 'a.md'), 'x', { encoding: 'utf8', lineEnding: 'lf' })
  expect(result).toMatchObject({ ok: false, code: 'io' })
})

test('替换失败时保留原文件并清理临时文件', async () => {
  const file = path.join(dir, 'a.md')
  await fs.writeFile(file, '原始内容', 'utf8')
  // Windows 上覆盖只读目标文件会让 rename 稳定失败，原文件保持不变。
  await fs.chmod(file, 0o444)
  try {
    const result = await writeDocumentFile(file, '新内容', { encoding: 'utf8', lineEnding: 'lf' })
    expect(result).toMatchObject({ ok: false, code: 'io' })
    expect(await fs.readFile(file, 'utf8')).toBe('原始内容')
    const entries = await fs.readdir(dir)
    expect(entries.filter((name) => name.includes('.hypora-tmp-'))).toEqual([])
  } finally {
    await fs.chmod(file, 0o666)
  }
})
