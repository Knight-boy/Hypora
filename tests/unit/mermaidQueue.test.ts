import { expect, test } from 'vitest'
import { createSerialQueue } from '../../src/renderer/src/editor/mermaidLoader'

test('任务按调用顺序串行执行', async () => {
  const run = createSerialQueue()
  const log: string[] = []
  const first = run(async () => {
    log.push('start1')
    await new Promise((resolve) => setTimeout(resolve, 30))
    log.push('end1')
    return 1
  })
  const second = run(async () => {
    log.push('start2')
    log.push('end2')
    return 2
  })
  expect(await Promise.all([first, second])).toEqual([1, 2])
  expect(log).toEqual(['start1', 'end1', 'start2', 'end2'])
})

test('前一个任务失败不阻塞后续任务', async () => {
  const run = createSerialQueue()
  const failing = run(async () => {
    throw new Error('boom')
  })
  await expect(failing).rejects.toThrow('boom')
  const next = run(async () => 'ok')
  expect(await next).toBe('ok')
})
