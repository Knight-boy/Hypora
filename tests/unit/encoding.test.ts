import { expect, test } from 'vitest'
import { decodeDocument, detectLineEnding, encodeDocument } from '../../src/main/lib/encoding'

test('解码不带 BOM 的 UTF-8', () => {
  expect(decodeDocument(Buffer.from('# 你好', 'utf8'))).toEqual({ text: '# 你好', encoding: 'utf8' })
})

test('解码带 BOM 的 UTF-8，返回的文本不含 BOM', () => {
  const buf = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('正文', 'utf8')])
  expect(decodeDocument(buf)).toEqual({ text: '正文', encoding: 'utf8-bom' })
})

test('GBK 编码的中文不是合法 UTF-8，返回 null', () => {
  expect(decodeDocument(Buffer.from([0xd6, 0xd0, 0xce, 0xc4]))).toBeNull()
})

test('解码空文件', () => {
  expect(decodeDocument(Buffer.alloc(0))).toEqual({ text: '', encoding: 'utf8' })
})

test('编码时原样保留 BOM', () => {
  const buf = encodeDocument('正文', 'utf8-bom', 'lf')
  expect([...buf.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
  expect(buf.subarray(3).toString('utf8')).toBe('正文')
})

test('检测换行风格：含 CRLF 则为 crlf，否则为 lf', () => {
  expect(detectLineEnding('a\r\nb')).toBe('crlf')
  expect(detectLineEnding('a\nb')).toBe('lf')
  expect(detectLineEnding('')).toBe('lf')
})

test('按 crlf 写回时把 LF 换成 CRLF', () => {
  expect(encodeDocument('a\nb\n', 'utf8', 'crlf').toString('utf8')).toBe('a\r\nb\r\n')
})
