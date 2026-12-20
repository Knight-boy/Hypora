import { expect, test } from 'vitest'
import { createSettingsStore } from '../../src/main/lib/settingsStore'

type State = { count: number; label: string }

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('连续更新只写一次最终值', async () => {
  const writes: State[] = []
  const store = createSettingsStore<State>({
    read: async () => ({ count: 0, label: 'a' }),
    write: async (value) => {
      writes.push(value)
    },
    delayMs: 10,
  })
  const first = store.update((s) => ({ ...s, count: s.count + 1 }))
  const second = store.update((s) => ({ ...s, count: s.count + 1, label: 'b' }))
  expect(await first).toEqual({ count: 2, label: 'b' })
  expect(await second).toEqual({ count: 2, label: 'b' })
  expect(writes).toEqual([{ count: 2, label: 'b' }])
})

test('读取前先冲刷待写内容', async () => {
  const disk = { value: 'disk' }
  const writes: string[] = []
  const store = createSettingsStore<{ value: string }>({
    read: async () => ({ ...disk }),
    write: async (value) => {
      writes.push(value.value)
      disk.value = value.value
    },
    delayMs: 10,
  })
  void store.update(() => ({ value: 'pending' }))
  expect(await store.load()).toEqual({ value: 'pending' })
  expect(writes).toEqual(['pending'])
})

test('读取期间的新更新不会被磁盘旧值覆盖', async () => {
  let readCount = 0
  let releaseRead: ((value: { value: string }) => void) | null = null
  const store = createSettingsStore<{ value: string }>({
    read: async () => {
      readCount += 1
      if (readCount === 1) return { value: 'initial' }
      return new Promise((resolve) => {
        releaseRead = resolve
      })
    },
    write: async () => undefined,
    delayMs: 10,
  })
  await store.load()
  const loading = store.load()
  await delay(0)
  const updated = store.update(() => ({ value: 'fresh' }))
  releaseRead?.({ value: 'stale' })
  expect(await loading).toEqual({ value: 'fresh' })
  expect(await updated).toEqual({ value: 'fresh' })
})

test('写入失败拒绝等待者，后续更新可重试', async () => {
  let fail = true
  const writes: string[] = []
  const store = createSettingsStore<{ value: string }>({
    read: async () => ({ value: 'initial' }),
    write: async (value) => {
      if (fail) throw new Error('disk full')
      writes.push(value.value)
    },
    delayMs: 10,
  })
  await expect(store.update(() => ({ value: 'a' }))).rejects.toThrow('disk full')
  fail = false
  await expect(store.update((s) => ({ ...s, value: `${s.value}-b` }))).resolves.toEqual({ value: 'a-b' })
  expect(writes).toEqual(['a-b'])
})

test('flush 立即写入，不等防抖', async () => {
  const writes: string[] = []
  const store = createSettingsStore<{ value: string }>({
    read: async () => ({ value: 'initial' }),
    write: async (value) => {
      writes.push(value.value)
    },
    delayMs: 10_000,
  })
  const updated = store.update(() => ({ value: 'now' }))
  await store.flush()
  expect(writes).toEqual(['now'])
  await expect(updated).resolves.toEqual({ value: 'now' })
})
