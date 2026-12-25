import { expect, test, vi } from 'vitest'
import type { BrowserWindow, WebContents } from 'electron'

const electronState = vi.hoisted(() => ({
  updateSettings: vi.fn(async () => ({})),
}))

vi.mock('electron', () => ({
  app: { getPath: () => 'C:\\HyporaUserData' },
  BrowserWindow: class {},
  screen: { getAllDisplays: () => [] },
}))

vi.mock('../../src/main/settings', () => ({
  updateSettings: electronState.updateSettings,
}))

import { parseWindowRole, windowRoleArg } from '../../src/shared/window'
import { cascadeWindowBounds } from '../../src/main/lib/windowPlacement'
import {
  getLiveWindowOwnerIds,
  getPrimaryWindowContext,
  getWindowContextByWebContents,
  getWindowContextByWindow,
  getWindowContexts,
  onWindowContextDispose,
  registerWindowContext,
} from '../../src/main/windowState'
import { flushPendingBounds, trackWindowBounds } from '../../src/main/windowBounds'

test('parseWindowRole 解析角色参数并默认 primary', () => {
  expect(parseWindowRole(['electron', '--hypora-window-role=secondary'])).toBe('secondary')
  expect(parseWindowRole(['electron', '--hypora-window-role=primary'])).toBe('primary')
  expect(parseWindowRole(['electron'])).toBe('primary')
  expect(parseWindowRole(['electron', '--hypora-window-role=unknown'])).toBe('primary')
  expect(windowRoleArg('secondary')).toBe('--hypora-window-role=secondary')
  expect(windowRoleArg('primary')).toBe('--hypora-window-role=primary')
})

type FakeWindow = {
  webContents: { id: number }
  on: (event: string, listener: () => void) => void
  emit: (event: string) => void
}

function fakeWindow(id: number): FakeWindow {
  const listeners = new Map<string, Array<() => void>>()
  return {
    webContents: { id },
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
    },
    emit(event) {
      for (const listener of listeners.get(event) ?? []) listener()
    },
  }
}

test('窗口上下文注册、查询、owner 集合与关闭清理', () => {
  const primaryWin = fakeWindow(9001)
  const secondaryWin = fakeWindow(9002)
  const primary = registerWindowContext(primaryWin as unknown as BrowserWindow, {
    isPrimary: true,
    initialFolder: null,
  })
  const secondary = registerWindowContext(secondaryWin as unknown as BrowserWindow, {
    isPrimary: false,
    initialFolder: 'C:\\Vault',
  })

  expect(primary.id).toBe(9001)
  expect(primary.window).toBe(primaryWin)
  expect(primary.isPrimary).toBe(true)
  expect(primary.folderPath).toBeNull()
  expect(primary.activeDocumentPath).toBeNull()
  expect(secondary.isPrimary).toBe(false)
  expect(secondary.folderPath).toBe('C:\\Vault')
  expect(primary.ownerId).not.toBe(secondary.ownerId)
  expect(primary.ownerId.length).toBeGreaterThan(0)

  expect(getWindowContextByWebContents({ id: 9001 } as WebContents)).toBe(primary)
  expect(getWindowContextByWindow(secondaryWin as unknown as BrowserWindow)).toBe(secondary)
  expect(getPrimaryWindowContext()).toBe(primary)
  expect(getWindowContexts().map((context) => context.id)).toEqual(expect.arrayContaining([9001, 9002]))
  expect([...getLiveWindowOwnerIds()]).toEqual(expect.arrayContaining([primary.ownerId, secondary.ownerId]))

  const disposed: string[] = []
  onWindowContextDispose(primary, () => disposed.push('first'))
  onWindowContextDispose(primary, () => disposed.push('second'))
  secondaryWin.emit('closed')
  expect(getWindowContextByWindow(secondaryWin as unknown as BrowserWindow)).toBeNull()
  expect(getLiveWindowOwnerIds().has(secondary.ownerId)).toBe(false)
  expect(disposed).toEqual([])

  primaryWin.emit('closed')
  expect(disposed).toEqual(['first', 'second'])
  expect(getWindowContextByWindow(primaryWin as unknown as BrowserWindow)).toBeNull()
  expect(getPrimaryWindowContext()).toBeNull()

  const late: string[] = []
  onWindowContextDispose(primary, () => late.push('late'))
  expect(late).toEqual(['late'])
})

test('次级窗口从创建者位置偏移 24px 并约束在工作区内', () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 }
  expect(cascadeWindowBounds({ x: 100, y: 80, width: 1000, height: 700 }, workArea)).toEqual({
    x: 124,
    y: 104,
    width: 1000,
    height: 700,
  })
  expect(cascadeWindowBounds({ x: 900, y: 340, width: 1000, height: 700 }, workArea)).toEqual({
    x: 920,
    y: 340,
    width: 1000,
    height: 700,
  })
  expect(cascadeWindowBounds({ x: 100, y: 80, width: 2400, height: 1400 }, workArea)).toEqual({
    x: 0,
    y: 0,
    width: 1920,
    height: 1040,
  })
})

function boundsWindow() {
  const handlers = new Map<string, () => void>()
  return {
    handlers,
    win: {
      on: (event: string, listener: () => void) => {
        handlers.set(event, listener)
      },
      isDestroyed: () => false,
      getNormalBounds: () => ({ x: 10, y: 20, width: 800, height: 600 }),
      isMaximized: () => false,
    } as unknown as BrowserWindow,
  }
}

test('trackWindowBounds persist=false 不写入窗口位置设置', async () => {
  electronState.updateSettings.mockClear()
  const secondary = boundsWindow()
  trackWindowBounds(secondary.win, { persist: false })
  expect(secondary.handlers.has('resize')).toBe(false)
  expect(secondary.handlers.has('move')).toBe(false)
  expect(secondary.handlers.has('close')).toBe(true)
  secondary.handlers.get('close')?.()
  await flushPendingBounds()
  expect(electronState.updateSettings).not.toHaveBeenCalled()

  const primary = boundsWindow()
  trackWindowBounds(primary.win)
  primary.handlers.get('close')?.()
  await flushPendingBounds()
  expect(electronState.updateSettings).toHaveBeenCalledWith({
    windowBounds: { x: 10, y: 20, width: 800, height: 600, maximized: false },
  })
})
