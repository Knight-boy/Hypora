import { expect, test } from 'vitest'
import { createZip } from '../../src/main/lib/zip'
import { readZip } from '../helpers/zipReader'

test('createZip 拒绝超过 ZIP 条目数上限的输入', () => {
  const entries = Array.from({ length: 65536 }, (_, index) => ({
    name: `f${index}`,
    data: new Uint8Array(),
  }))
  expect(() => createZip(entries)).toThrow('ZIP 条目过多')
})

test('createZip 打包多个文件并能被读回', () => {
  const big = '重复内容'.repeat(5000)
  const zip = createZip([
    { name: '[Content_Types].xml', data: Buffer.from('<Types/>', 'utf8') },
    { name: 'word/document.xml', data: Buffer.from(`<w:t>${big}</w:t>`, 'utf8') },
    { name: 'empty.txt', data: new Uint8Array() },
  ])
  expect(zip.subarray(0, 2).toString('latin1')).toBe('PK')
  const files = readZip(zip)
  expect([...files.keys()]).toEqual(['[Content_Types].xml', 'word/document.xml', 'empty.txt'])
  expect(files.get('[Content_Types].xml')?.toString('utf8')).toBe('<Types/>')
  expect(files.get('word/document.xml')?.toString('utf8')).toBe(`<w:t>${big}</w:t>`)
  expect(files.get('empty.txt')?.length).toBe(0)
})
