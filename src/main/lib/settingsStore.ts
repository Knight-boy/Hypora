export type SettingsStoreOptions<T> = {
  read: () => Promise<T>
  write: (value: T) => Promise<void>
  delayMs?: number
  onChange?: (value: T) => void
}

export type SettingsStore<T> = {
  load: () => Promise<T>
  update: (apply: (current: T) => T) => Promise<T>
  flush: () => Promise<void>
}

type Waiter<T> = { version: number; resolve: (value: T) => void; reject: (error: unknown) => void }

const DEFAULT_DELAY_MS = 150

// 内存缓存 + 串行写入 + 防抖合并：连续更新只落盘一次，读取前先冲刷，退出前可显式 flush。
export function createSettingsStore<T>(options: SettingsStoreOptions<T>): SettingsStore<T> {
  const delayMs = options.delayMs ?? DEFAULT_DELAY_MS
  let cache: T | null = null
  let loading: Promise<T> | null = null
  let version = 0
  let persistedVersion = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let drainPromise: Promise<void> | null = null
  let applying: Promise<void> = Promise.resolve()
  const waiters: Waiter<T>[] = []

  const ensureCache = (): Promise<T> => {
    if (cache !== null) return Promise.resolve(cache)
    if (loading === null) {
      loading = options
        .read()
        .then((value) => {
          if (cache === null) cache = value
          return cache
        })
        .finally(() => {
          loading = null
        })
    }
    return loading
  }

  const settle = (upTo: number): void => {
    for (let i = waiters.length - 1; i >= 0; i -= 1) {
      if (waiters[i].version > upTo) continue
      waiters[i].resolve(cache as T)
      waiters.splice(i, 1)
    }
  }

  const fail = (error: unknown): void => {
    for (const waiter of waiters.splice(0)) waiter.reject(error)
  }

  const clearTimer = (): void => {
    if (timer === null) return
    clearTimeout(timer)
    timer = null
  }

  const drain = (): Promise<void> => {
    if (drainPromise !== null) return drainPromise
    if (cache === null || version <= persistedVersion) return Promise.resolve()
    const run = (async () => {
      while (cache !== null && version > persistedVersion) {
        const target = version
        const value = cache
        await options.write(value)
        persistedVersion = target
        settle(target)
      }
    })()
    drainPromise = run
    run.then(
      () => {
        if (drainPromise === run) drainPromise = null
      },
      (error) => {
        if (drainPromise === run) drainPromise = null
        fail(error)
      },
    )
    return run
  }

  const schedule = (): void => {
    clearTimer()
    timer = setTimeout(() => {
      timer = null
      void drain().catch(() => undefined)
    }, delayMs)
  }

  const update = (apply: (current: T) => T): Promise<T> => {
    let waiter: { resolve: (value: T) => void; reject: (error: unknown) => void } | null = null
    const result = new Promise<T>((resolve, reject) => {
      waiter = { resolve, reject }
    })
    // 串行应用更新，保证连续调用按顺序合并到最新值，且 flush/load 能看到已发起的更新。
    const job = applying.then(async () => {
      const current = await ensureCache()
      const next = apply(current)
      cache = next
      version += 1
      options.onChange?.(next)
      schedule()
      waiters.push({ version, ...(waiter as NonNullable<typeof waiter>) })
    })
    job.catch((error: unknown) => waiter?.reject(error))
    applying = job.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  const flush = async (): Promise<void> => {
    await applying
    clearTimer()
    await drain()
  }

  const load = async (): Promise<T> => {
    try {
      await flush()
    } catch {
      // 写入失败已由等待者收到；仍继续读取磁盘，避免读取被卡住。
    }
    const readVersion = version
    const value = await options.read()
    if (version === readVersion) {
      cache = value
      options.onChange?.(value)
    }
    return cache ?? value
  }

  return { load, update, flush }
}
