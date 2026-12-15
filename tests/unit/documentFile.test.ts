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
