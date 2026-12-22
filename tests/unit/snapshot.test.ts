import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { makePng } from '../helpers/png'

type SnapshotState = {
  tempRoot: string
  executeMode: 'ok' | 'null' | 'timeout' | 'empty' | 'blank'
  loadMode: 'ok' | 'hang'
  css: string
  contentSize: [number, number] | null
  captureRect: { x: number; y: number; width: number; height: number } | null
  loadedFile: string | null
  loadedHtml: string | null
  loadedExists: boolean
  destroyed: boolean
  png: Buffer | null
  bitmap: Buffer | null
  created: number
}

const state = vi.hoisted<SnapshotState>(() => ({
  tempRoot: '',
  executeMode: 'ok',
  loadMode: 'ok',
  css: '',
  contentSize: null,
  captureRect: null,
  loadedFile: null,
  loadedHtml: null,
  loadedExists: false,
  destroyed: false,
  png: null,
  bitmap: null,
  created: 0,
}))

vi.mock('electron', () => ({
  app: { getPath: () => state.tempRoot },
  session: {
    fromPartition: () => ({ webRequest: { onBeforeRequest: () => {} } }),
  },
  BrowserWindow: class {
    constructor() {
      state.created += 1
      state.destroyed = false
    }

    webContents = {
      setWindowOpenHandler: () => {},
      on: () => {},
      insertCSS: async (css: string) => {
        state.css = css
      },
      executeJavaScript: (script: string) => {
        if (script.includes('getBoundingClientRect')) {
          if (state.executeMode === 'null') return Promise.resolve(null)
          if (state.executeMode === 'timeout') return new Promise(() => {})
          return Promise.resolve({ width: 120, height: 40 })
        }
        return Promise.resolve(true)
      },
      capturePage: async (rect: { x: number; y: number; width: number; height: number }) => {
        state.captureRect = rect
        if (state.executeMode === 'empty') {
          return { isEmpty: () => true, toPNG: () => Buffer.alloc(0), toBitmap: () => Buffer.alloc(0) }
        }
        return {
          isEmpty: () => false,
          toPNG: () => state.png ?? Buffer.alloc(0),
          toBitmap: () =>
            state.executeMode === 'blank' ? Buffer.alloc(16, 255) : (state.bitmap ?? Buffer.alloc(0)),
        }
      },
    }

    setContentSize(width: number, height: number): void {
      state.contentSize = [width, height]
    }

    async loadFile(file: string): Promise<void> {
      state.loadedFile = file
      state.loadedExists = existsSync(file)
      state.loadedHtml = existsSync(file) ? readFileSync(file, 'utf8') : null
      if (state.loadMode === 'hang') return new Promise(() => {})
    }

    destroy(): void {
      state.destroyed = true
    }

    isDestroyed(): boolean {
      return state.destroyed
    }
  },
}))

import { rasterizeSnapshot, createSnapshotRenderer } from '../../src/main/lib/snapshot'
import type { DocxSnapshotNode } from '../../src/shared/docx'

const snapshot: DocxSnapshotNode = {
  type: 'snapshot',
  kind: 'math',
  html: '<div id="docx-snapshot">x</div>',
  alt: '公式',
}

beforeEach(() => {
  state.tempRoot = mkdtempSync(join(tmpdir(), 'hypora-snapshot-test-'))
  state.executeMode = 'ok'
  state.loadMode = 'ok'
  state.css = ''
  state.contentSize = null
  state.captureRect = null
  state.loadedFile = null
  state.loadedHtml = null
  state.loadedExists = false
  state.destroyed = false
  state.png = makePng(120, 40)
  state.bitmap = Buffer.from([0, 0, 0, 255])
  state.created = 0
})

afterEach(() => {
  rmSync(state.tempRoot, { recursive: true, force: true })
})

test('渲染快照：注入 2 倍缩放与 CSP、测量尺寸、返回 PNG 并销毁窗口与临时文件', async () => {
  const png = await rasterizeSnapshot(snapshot)
  expect(png.subarray(0, 4).toString('latin1')).toBe('\x89PNG')
  expect(state.css).toContain('scale(2)')
  expect(state.loadedHtml).toContain('Content-Security-Policy')
  expect(state.loadedHtml).toContain("default-src 'none'")
  expect(state.contentSize).toEqual([120, 40])
  expect(state.captureRect).toEqual({ x: 0, y: 0, width: 120, height: 40 })
  expect(state.loadedExists).toBe(true)
  expect(state.loadedFile).toContain('snapshot.html')
  expect(state.destroyed).toBe(true)
  const tempDir = join(state.loadedFile!, '..')
  expect(existsSync(tempDir)).toBe(false)
})

test('空图 / 空白图 / 无效尺寸 / 渲染超时 / 加载挂起都拒绝并销毁窗口', async () => {
  state.executeMode = 'empty'
  await expect(rasterizeSnapshot(snapshot)).rejects.toThrow('快照')
  expect(state.destroyed).toBe(true)

  state.destroyed = false
  state.executeMode = 'blank'
  await expect(rasterizeSnapshot(snapshot)).rejects.toThrow('快照')
  expect(state.destroyed).toBe(true)

  state.destroyed = false
  state.executeMode = 'null'
  await expect(rasterizeSnapshot(snapshot)).rejects.toThrow()
  expect(state.destroyed).toBe(true)

  state.destroyed = false
  state.executeMode = 'timeout'
  await expect(rasterizeSnapshot(snapshot, { timeoutMs: 20 })).rejects.toThrow('超时')
  expect(state.destroyed).toBe(true)
  expect(existsSync(dirname(state.loadedFile!))).toBe(false)

  state.destroyed = false
  state.executeMode = 'ok'
  state.loadMode = 'hang'
  await expect(rasterizeSnapshot(snapshot, { timeoutMs: 20 })).rejects.toThrow('超时')
  expect(state.destroyed).toBe(true)
  expect(existsSync(dirname(state.loadedFile!))).toBe(false)
})

test('快照渲染器复用一个隐藏窗口，超时后重建', async () => {
  const renderer = createSnapshotRenderer()
  await renderer.rasterize(snapshot)
  await renderer.rasterize(snapshot)
  expect(state.created).toBe(1)

  state.executeMode = 'timeout'
  await expect(renderer.rasterize(snapshot, { timeoutMs: 20 })).rejects.toThrow('超时')
  state.executeMode = 'ok'
  await renderer.rasterize(snapshot)
  expect(state.created).toBe(2)
  await renderer.dispose()
})
