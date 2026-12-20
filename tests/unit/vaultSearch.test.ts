import { expect, test } from 'vitest'
import { findMatchesInText } from '../../src/main/lib/vaultSearch'

test('逐行大小写不敏感匹配，行号从 1 开始', () => {
  expect(findMatchesInText('Hello\nworld HELLO\n', 'hello', { perFile: 10, totalRemaining: 10 })).toEqual({
    matches: [
      { line: 1, text: 'Hello', start: 0, end: 5 },
      { line: 2, text: 'world HELLO', start: 6, end: 11 },
    ],
    truncated: false,
  })
})

test('空查询、中文与每文件上限', () => {
  expect(findMatchesInText('x', '', { perFile: 10, totalRemaining: 10 }).matches).toEqual([])
  expect(findMatchesInText('中文笔记\n', '笔记', { perFile: 10, totalRemaining: 10 }).matches[0]).toMatchObject({
    line: 1,
    start: 2,
    end: 4,
  })
  expect(findMatchesInText('a\na\na\n', 'a', { perFile: 2, totalRemaining: 10 })).toMatchObject({ truncated: true })
})

test('总数上限与超长行窗口', () => {
  const limited = findMatchesInText('a\nb\nc\n', 'a', { perFile: 10, totalRemaining: 1 })
  expect(limited.matches).toHaveLength(1)
  expect(limited.truncated).toBe(true)

  const long = `${'x'.repeat(500)}needle${'y'.repeat(500)}`
  const match = findMatchesInText(long, 'needle', { perFile: 10, totalRemaining: 10 }).matches[0]
  expect(match.text.length).toBeLessThanOrEqual(400)
  expect(match.text.slice(match.start, match.end)).toBe('needle')
})
