import { watch, type FSWatcher } from 'node:fs'
import { resolve } from 'node:path'
import type { ExternalChange } from '../../shared/ipc'
import { readDocumentFile } from './documentFile'

const WATCH_COALESCE_MS = 150

export type ExternalChangeListener = (change: ExternalChange) => void

export interface DocumentWatchers {
  arm(filePath: string, baselineContent: string): void
  unwatch(filePath: string): void
  dispose(): void
}

interface WatchState {
  key: string
  filePath: string
  baseline: string
  watcher: FSWatcher | null
  timer: NodeJS.Timeout | null
  deleted: boolean
  checkInFlight: boolean
  checkAgain: boolean
}

function normalize(content: string): string {
  return content.replace(/\r\n/g, '\n')
}

function pathKey(filePath: string): string {
  return resolve(filePath).toLowerCase()
}

export function createDocumentWatchers(listener: ExternalChangeListener): DocumentWatchers {
  const states = new Map<string, WatchState>()

  function isActive(state: WatchState): boolean {
    return states.get(state.key) === state
  }

  function clearTimer(state: WatchState): void {
    if (state.timer === null) return
    clearTimeout(state.timer)
    state.timer = null
  }

  function closeWatcher(state: WatchState): void {
    const active = state.watcher
    state.watcher = null
    if (active === null) return
    try {
      active.close()
    } catch {
      // 监听器已经关闭时忽略。
    }
  }

  function stopState(state: WatchState): void {
    clearTimer(state)
    closeWatcher(state)
  }

  function scheduleCheck(state: WatchState, delay: number): void {
    if (!isActive(state)) return
    clearTimer(state)
    state.timer = setTimeout(() => {
      state.timer = null
      if (!isActive(state)) return
      void check(state)
    }, delay)
  }

  async function check(state: WatchState): Promise<void> {
    if (!isActive(state)) return
    if (state.checkInFlight) {
      state.checkAgain = true
      return
    }
    state.checkInFlight = true
    try {
      const result = await readDocumentFile(state.filePath)
      if (!isActive(state)) return
      if (!result.ok) {
        if (result.code === 'not-found' && !state.deleted) {
          state.deleted = true
          listener({ kind: 'deleted', filePath: state.filePath })
        }
        return
      }
      state.deleted = false
      if (result.content === state.baseline) return
      state.baseline = result.content
      listener({
        kind: 'content',
        filePath: state.filePath,
        content: result.content,
        encoding: result.encoding,
        lineEnding: result.lineEnding,
      })
    } finally {
      state.checkInFlight = false
      if (isActive(state) && state.checkAgain) {
        state.checkAgain = false
        scheduleCheck(state, WATCH_COALESCE_MS)
      }
    }
  }

  function startWatching(state: WatchState): void {
    let next: FSWatcher
    try {
      next = watch(state.filePath, () => {
        if (!isActive(state) || state.watcher !== next) return
        scheduleCheck(state, WATCH_COALESCE_MS)
      })
    } catch {
      // 文件可能已在读取后消失；由启动后的首次检查报告删除。
      return
    }
    state.watcher = next
    next.on('error', () => {
      if (!isActive(state) || state.watcher !== next) return
      closeWatcher(state)
    })
  }

  function unwatch(filePath: string): void {
    const key = pathKey(filePath)
    const state = states.get(key)
    if (state === undefined) return
    states.delete(key)
    stopState(state)
  }

  function arm(filePath: string, baselineContent: string): void {
    const key = pathKey(filePath)
    const previous = states.get(key)
    if (previous !== undefined) {
      states.delete(key)
      stopState(previous)
    }
    const state: WatchState = {
      key,
      filePath,
      baseline: normalize(baselineContent),
      watcher: null,
      timer: null,
      deleted: false,
      checkInFlight: false,
      checkAgain: false,
    }
    states.set(key, state)
    startWatching(state)
    // 捕获在开始监听前已经发生的外部修改或删除。
    scheduleCheck(state, 0)
  }

  function dispose(): void {
    for (const state of states.values()) stopState(state)
    states.clear()
  }

  return { arm, unwatch, dispose }
}
