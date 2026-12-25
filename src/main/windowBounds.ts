import { app, BrowserWindow, screen } from 'electron'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { normalizeWindowBounds, type WindowBounds } from '../shared/settings'
import { isBoundsVisible } from './lib/windowBounds'
import { updateSettings } from './settings'

const DEBOUNCE_MS = 400
let pending: Promise<void> = Promise.resolve()

export function initialWindowBounds(): WindowBounds | null {
  let raw: unknown = null
  try {
    raw = JSON.parse(readFileSync(join(app.getPath('userData'), 'settings.json'), 'utf8')) as unknown
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  const bounds = normalizeWindowBounds((raw as Record<string, unknown>).windowBounds)
  if (bounds === null) return null
  const workAreas = screen.getAllDisplays().map((display) => display.workArea)
  return isBoundsVisible(bounds, workAreas) ? bounds : null
}

export function trackWindowBounds(win: BrowserWindow, options?: { persist?: boolean }): void {
  const persist = options?.persist ?? true
  let timer: ReturnType<typeof setTimeout> | null = null
  const save = (): void => {
    if (!persist || win.isDestroyed()) return
    const rect = win.getNormalBounds()
    const bounds: WindowBounds = {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
      maximized: win.isMaximized(),
    }
    pending = pending
      .then(() =>
        updateSettings({ windowBounds: bounds }).then(
          () => undefined,
          (error: unknown) => console.error('[Hypora] 保存窗口位置失败', error),
        ),
      )
      .catch(() => undefined)
  }
  const schedule = (): void => {
    if (!persist) return
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      save()
    }, DEBOUNCE_MS)
  }
  if (persist) {
    win.on('resize', schedule)
    win.on('move', schedule)
  }
  win.on('close', () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    save()
  })
}

export function flushPendingBounds(): Promise<void> {
  return pending
}
