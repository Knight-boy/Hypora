export type PoolOptions<T> = { limit: number; dispose: (value: T) => void }

export type EditorPool<T> = {
  get(key: string): T | undefined
  take(key: string, accept?: (value: T) => boolean): T | undefined
  put(key: string, value: T): void
  drop(key: string): void
  retain(keys: ReadonlySet<string>): void
  setLimit(limit: number): void
  size(): number
}

export function createEditorPool<T>({ limit, dispose }: PoolOptions<T>): EditorPool<T> {
  const entries = new Map<string, T>()
  let currentLimit = limit

  const touch = (key: string, value: T): void => {
    entries.delete(key)
    entries.set(key, value)
  }

  const evict = (): void => {
    while (entries.size > Math.max(0, currentLimit)) {
      const oldest = entries.keys().next()
      if (oldest.done) return
      const value = entries.get(oldest.value)
      entries.delete(oldest.value)
      if (value !== undefined) dispose(value)
    }
  }

  return {
    get: (key) => {
      const value = entries.get(key)
      if (value === undefined) return undefined
      touch(key, value)
      return value
    },
    take: (key, accept) => {
      const value = entries.get(key)
      if (value === undefined) return undefined
      entries.delete(key)
      // 取出后不再回池：不接受就立即销毁，避免被遗弃的实例泄漏。
      if (accept !== undefined && !accept(value)) {
        dispose(value)
        return undefined
      }
      return value
    },
    put: (key, value) => {
      const previous = entries.get(key)
      if (previous !== undefined && previous !== value) dispose(previous)
      touch(key, value)
      evict()
    },
    drop: (key) => {
      const value = entries.get(key)
      if (value === undefined) return
      entries.delete(key)
      dispose(value)
    },
    retain: (keys) => {
      for (const [key, value] of Array.from(entries)) {
        if (keys.has(key)) continue
        entries.delete(key)
        dispose(value)
      }
    },
    setLimit: (limit) => {
      currentLimit = limit
      evict()
    },
    size: () => entries.size,
  }
}
