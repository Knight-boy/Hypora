import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

type SnapshotState = {
  tempRoot: string
  executeMode: 'ok' | 'null' | 'timeout' | 'empty'
  css: string
  contentSize: [number, number] | null
  captureRect: { x: number; y: number; width: number; height: number } | null
  loadedFile: string | null
  loadedExists: boolean
  destroyed: boolean
  png: Buffer | null
}

const state = vi.hoisted<SnapshotState>(() => ({
  tempRoot: '',
  executeMode: 'ok',
  css: '',
  contentSize: null,
  captureRect: null,
  loadedFile: null,
  loadedExists: false,
  destroyed: false,
  png: null,
}))

vi.mock('electron', () => ({
  app: { getPath: () => state.tempRoot },
  BrowserWindow: class {
    webContents = {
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
          return { isEmpty: () => true, toPNG: () => Buffer.alloc(0) }
        }
        return {
          isEmpty: () => false,
          toPNG: () => state.png ?? Buffer.alloc(0),
        }
      },
    }

    setContentSize(width: number, height: number): void {
      state.contentSize = [width, height]
    }

    async loadFile(file: string): Promise<void> {
      state.loadedFile = file
      state.loadedExists = existsSync(file)
    }

    destroy(): void {
      state.destroyed = true
    }

    isDestroyed(): boolean {
      return state.destroyed
    }
  },
}))

import { rasterizeSnapshot } from '../../src/main/lib/snapshot'
import type { DocxSnapshotNode } from '../../src/shared/docx'

function fakePng(width: number, height: number): Buffer {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'ascii')
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  b[24] = 8
  b[25] = 6
  return b
}

const snapshot: DocxSnapshotNode = {
  type: 'snapshot',
  kind: 'math',
  html: '<div id="docx-snapshot">x</div>',
  alt: '公式',
}

beforeEach(() => {
  state.tempRoot = mkdtempSync(join(tmpdir(), 'hypora-snapshot-test-'))
  state.executeMode = 'ok'
  state.css = ''
  state.contentSize = null
  state.captureRect = null
  state.loadedFile = null
  state.loadedExists = false
  state.destroyed = false
  state.png = fakePng(120, 40)
})

afterEach(() => {
  rmSync(state.tempRoot, { recursive: true, force: true })
})

test('渲染快照：注入 2 倍缩放、测量尺寸、返回 PNG 并销毁窗口与临时文件', async () => {
  const png = await rasterizeSnapshot(snapshot)
  expect(png.subarray(0, 4).toString('latin1')).toBe('\x89PNG')
  expect(state.css).toContain('scale(2)')
  expect(state.contentSize).toEqual([120, 40])
  expect(state.captureRect).toEqual({ x: 0, y: 0, width: 120, height: 40 })
  expect(state.loadedExists).toBe(true)
  expect(state.loadedFile).toContain('snapshot.html')
  expect(state.destroyed).toBe(true)
  const tempDir = join(state.loadedFile!, '..')
  expect(existsSync(tempDir)).toBe(false)
})

test('空图 / 无效尺寸 / 超时都拒绝并销毁窗口', async () => {
  state.executeMode = 'empty'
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
})
