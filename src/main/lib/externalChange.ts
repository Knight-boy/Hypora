import { watch, type FSWatcher } from 'node:fs'
import type { ExternalChange } from '../../shared/ipc'
import { readDocumentFile } from './documentFile'

const WATCH_COALESCE_MS = 150

export type ExternalChangeListener = (change: ExternalChange) => void

export interface DocumentWatcher {
  arm(filePath: string, baselineContent: string): void
  stop(): void
}

interface WatchState {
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

export function createDocumentWatcher(listener: ExternalChangeListener): DocumentWatcher {
  let current: WatchState | null = null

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

  function scheduleCheck(state: WatchState, delay: number): void {
    if (current !== state) return
    clearTimer(state)
    state.timer = setTimeout(() => {
      state.timer = null
      if (current !== state) return
      void check(state)
    }, delay)
  }

  async function check(state: WatchState): Promise<void> {
    if (current !== state) return
    if (state.checkInFlight) {
      state.checkAgain = true
      return
    }
    state.checkInFlight = true
    try {
      const result = await readDocumentFile(state.filePath)
      if (current !== state) return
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
      if (current === state && state.checkAgain) {
        state.checkAgain = false
        scheduleCheck(state, WATCH_COALESCE_MS)
      }
    }
  }

  function startWatching(state: WatchState): void {
    let next: FSWatcher
    try {
      next = watch(state.filePath, () => {
        if (current !== state || state.watcher !== next) return
        scheduleCheck(state, WATCH_COALESCE_MS)
      })
    } catch {
      // 文件可能已在读取后消失；由启动后的首次检查报告删除。
      return
    }
    state.watcher = next
    next.on('error', () => {
      if (current !== state || state.watcher !== next) return
      closeWatcher(state)
    })
  }

  function stop(): void {
    const state = current
    current = null
    if (state === null) return
    clearTimer(state)
    closeWatcher(state)
  }

  function arm(filePath: string, baselineContent: string): void {
    stop()
    const state: WatchState = {
      filePath,
      baseline: normalize(baselineContent),
      watcher: null,
      timer: null,
      deleted: false,
      checkInFlight: false,
      checkAgain: false,
    }
    current = state
    startWatching(state)
    // 捕获在开始监听前已经发生的外部修改或删除。
    scheduleCheck(state, 0)
  }

  return { arm, stop }
}
