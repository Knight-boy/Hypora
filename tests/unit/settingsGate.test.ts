import { expect, test } from 'vitest'
import { createSettingsGate } from '../../src/renderer/src/state/settingsGate'

test('只有最新一次设置更新可以应用响应', () => {
  const gate = createSettingsGate()
  const first = gate.nextVersion()
  expect(gate.isCurrent(first)).toBe(true)
  const second = gate.nextVersion()
  expect(gate.isCurrent(first)).toBe(false)
  expect(gate.isCurrent(second)).toBe(true)
})

test('乐观返回后仍能拒绝迟到的旧响应', () => {
  const gate = createSettingsGate()
  const pending = gate.nextVersion()
  gate.nextVersion()
  expect(gate.isCurrent(pending)).toBe(false)
})
