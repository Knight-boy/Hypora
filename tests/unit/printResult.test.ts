import { expect, test } from 'vitest'
import { printResult } from '../../src/main/lib/printResult'

test('打印结果：成功、取消（含 Windows 真实原因）与失败', () => {
  expect(printResult(true)).toEqual({ ok: true })
  expect(printResult(false, 'Print job canceled')).toEqual({ canceled: true })
  expect(printResult(false, 'cancelled')).toEqual({ canceled: true })
  expect(printResult(false, 'Canceled')).toEqual({ canceled: true })
  expect(printResult(false, 'printer unavailable')).toEqual({
    ok: false,
    message: 'printer unavailable',
  })
  expect(printResult(false)).toEqual({ ok: false, message: '未知错误' })
})
