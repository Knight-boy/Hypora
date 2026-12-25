import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, vi } from 'vitest'
import type { WindowContext } from '../../src/main/windowState'
import { IPC } from '../../src/shared/ipc'
import {
  hasDocumentOrVaultRoots,
  isAllowedMediaPath,
  isWithinRoot,
  mediaRootCandidates,
  MediaRootRegistry,
  normalizeAllowedMediaRelativePath,
} from '../../src/main/lib/mediaRoots'

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

test('多窗口根目录并集允许各自目录，未打开文档时不做媒体扩展名兜底', () => {
  const rootA = join(tmpdir(), 'hypora-root-a')
  const rootB = join(tmpdir(), 'hypora-root-b')
  const outside = join(tmpdir(), 'hypora-root-outside')
  const pending = join(tmpdir(), 'hypora-root-pending')
  const registry = new MediaRootRegistry()
  registry.setDocumentDirectory(1, join(rootA, 'docs'))
  registry.setVaultDirectory(1, rootA)
  registry.setDocumentDirectory(2, join(rootB, 'docs'))
  registry.setVaultDirectory(2, rootB)

  const view = registry.view(pending)
  expect(view.documentDirectories).toHaveLength(2)
  expect(view.vaultDirectories).toHaveLength(2)
  expect(isAllowedMediaPath(join(rootA, 'docs', 'note.txt'), view)).toBe(true)
  expect(isAllowedMediaPath(join(rootA, 'secret.txt'), view)).toBe(true)
  expect(isAllowedMediaPath(join(rootB, 'docs', 'note.txt'), view)).toBe(true)
  expect(isAllowedMediaPath(join(rootB, 'secret.txt'), view)).toBe(true)
  expect(isAllowedMediaPath(join(pending, 'pending.png'), view)).toBe(true)
  expect(isAllowedMediaPath(join(outside, 'secret.txt'), view)).toBe(false)
  // 文档相对路径的 ../ 兜底仍保留：存在活动文档根目录时放行媒体扩展名。
  expect(isAllowedMediaPath(join(outside, 'relative.png'), view)).toBe(true)

  // 没有活动文档根目录时，根目录之外的媒体扩展名也不再放行。
  const vaultOnly = new MediaRootRegistry()
  vaultOnly.setVaultDirectory(1, rootA)
  const vaultOnlyView = vaultOnly.view(pending)
  expect(isAllowedMediaPath(join(rootA, 'secret.txt'), vaultOnlyView)).toBe(true)
  expect(isAllowedMediaPath(join(outside, 'relative.png'), vaultOnlyView)).toBe(false)
})

test('窗口移除根目录后拒绝旧根路径，根相对候选也不再包含旧目录', () => {
  const rootA = join(tmpdir(), 'hypora-remove-a')
  const rootB = join(tmpdir(), 'hypora-remove-b')
  const pending = join(tmpdir(), 'hypora-remove-pending')
  const registry = new MediaRootRegistry()
  registry.setDocumentDirectory(1, join(rootA, 'docs'))
  registry.setVaultDirectory(1, rootA)
  registry.setDocumentDirectory(2, join(rootB, 'docs'))
  registry.setVaultDirectory(2, rootB)

  const before = registry.view(pending)
  expect(isAllowedMediaPath(join(rootB, 'secret.txt'), before)).toBe(true)
  expect(mediaRootCandidates(null, before).map((root) => root.toLowerCase())).toContain(
    rootB.toLowerCase(),
  )

  registry.removeWindow(2)
  const after = registry.view(pending)
  expect(after.documentDirectories).toHaveLength(1)
  expect(after.vaultDirectories).toHaveLength(1)
  expect(isAllowedMediaPath(join(rootB, 'secret.txt'), after)).toBe(false)
  expect(isAllowedMediaPath(join(rootA, 'secret.txt'), after)).toBe(true)
  expect(mediaRootCandidates(null, after).map((root) => root.toLowerCase())).not.toContain(
    rootB.toLowerCase(),
  )
  // 只剩窗口 A，但 A 已经没有当前文档：旧窗口 B 的媒体文件也被拒绝。
  registry.setDocumentDirectory(1, null)
  const noDocument = registry.view(pending)
  expect(isAllowedMediaPath(join(rootB, 'assets', 'pic.png'), noDocument)).toBe(false)
  expect(isAllowedMediaPath(join(rootA, 'assets', 'pic.png'), noDocument)).toBe(true)
  expect(hasDocumentOrVaultRoots(noDocument)).toBe(true)

  registry.setVaultDirectory(1, null)
  expect(hasDocumentOrVaultRoots(registry.view(pending))).toBe(false)
})

test('根相对路径拒绝 ../ 穿越与非媒体扩展名', () => {
  expect(normalizeAllowedMediaRelativePath('../../Windows/win.png')).toBeNull()
  expect(normalizeAllowedMediaRelativePath('..\\..\\Windows\\win.png')).toBeNull()
  expect(normalizeAllowedMediaRelativePath('assets/../../secret.png')).toBeNull()
  expect(normalizeAllowedMediaRelativePath('Windows/win.ini')).toBeNull()
  expect(normalizeAllowedMediaRelativePath('assets/readme.txt')).toBeNull()
  expect(normalizeAllowedMediaRelativePath('assets/pic.PNG')).toBe('assets/pic.PNG')
  expect(normalizeAllowedMediaRelativePath('assets/clip.mp4')).toBe('assets/clip.mp4')
  expect(normalizeAllowedMediaRelativePath('assets/../pic.png')).toBe('pic.png')

  const root = join(tmpdir(), 'hypora-traversal-root')
  expect(isWithinRoot(root, join(root, 'assets', 'pic.png'))).toBe(true)
  expect(isWithinRoot(root, join(root, '..', 'other', 'pic.png'))).toBe(false)
})

const electronState = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
  protocolHandler: null as null | ((request: Request) => Promise<Response>),
  userData: '',
  contexts: new Map<number, unknown>(),
  disposers: new Map<number, Array<() => void>>(),
}))

vi.mock('electron', () => ({
  app: { getPath: () => electronState.userData },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) => {
      electronState.handlers.set(channel, handler)
    },
  },
  protocol: {
    handle: (_scheme: string, handler: (request: Request) => Promise<Response>) => {
      electronState.protocolHandler = handler
    },
  },
}))

vi.mock('../../src/main/windowState', () => ({
  getWindowContextByWebContents: (sender: { id: number } | null) =>
    sender ? (electronState.contexts.get(sender.id) ?? null) : null,
  onWindowContextDispose: (context: { id: number }, dispose: () => void) => {
    const list = electronState.disposers.get(context.id) ?? []
    list.push(dispose)
    electronState.disposers.set(context.id, list)
  },
}))

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

type TestContext = WindowContext & { window: { isDestroyed: () => boolean; webContents: { send: () => void } } }

function makeContext(id: number): TestContext {
  return {
    id,
    window: { isDestroyed: () => false, webContents: { send: () => undefined } },
    isPrimary: id === 1,
    ownerId: `owner-${id}`,
    folderPath: null,
    activeDocumentPath: null,
  } as unknown as TestContext
}

async function setupImagesModule(): Promise<{
  images: typeof import('../../src/main/images')
  userData: string
}> {
  vi.resetModules()
  electronState.handlers.clear()
  electronState.protocolHandler = null
  electronState.contexts.clear()
  electronState.disposers.clear()
  electronState.userData = tempDir('hypora-images-unit-')
  const images = await import('../../src/main/images')
  images.registerImageIpc()
  return { images, userData: electronState.userData }
}

function invoke(
  channel: string,
  context: TestContext,
  ...args: unknown[]
): Promise<unknown> {
  const handler = electronState.handlers.get(channel)
  if (!handler) throw new Error(`missing handler ${channel}`)
  return handler({ sender: { id: context.id } }, ...args)
}

async function fetchMediaStatus(url: string): Promise<number> {
  if (!electronState.protocolHandler) throw new Error('protocol handler not registered')
  const response = await electronState.protocolHandler({
    url,
    method: 'GET',
    headers: new Headers(),
  } as Request)
  await response.arrayBuffer().catch(() => undefined)
  return response.status
}

function mediaUrl(filePath: string): string {
  return `hypora-file://local/${encodeURIComponent(filePath)}`
}

test('saveImage / importImage / clearCurrentDocument 按发送方窗口的当前文档隔离', async () => {
  const { images, userData } = await setupImagesModule()
  const contextA = makeContext(1)
  const contextB = makeContext(2)
  electronState.contexts.set(contextA.id, contextA)
  electronState.contexts.set(contextB.id, contextB)
  const vaultA = tempDir('hypora-vault-a-')
  const vaultB = tempDir('hypora-vault-b-')
  const pngBytes = Buffer.from(PNG_BASE64, 'base64')

  // 没有当前文档时写入共享 pending-assets。
  const pendingResult = await invoke(IPC.saveImage, contextA, {
    data: new Uint8Array(pngBytes),
    extension: 'png',
  })
  expect(pendingResult).toMatchObject({ ok: true })
  if (!pendingResult || typeof pendingResult !== 'object' || !('relativePath' in pendingResult)) return
  const pendingRelative = String(pendingResult.relativePath)
  expect(pendingRelative).toMatch(/^pending-assets\/[^/]+\.png$/)
  expect(readFileSync(join(userData, 'pending-assets', pendingRelative.slice('pending-assets/'.length))).equals(pngBytes)).toBe(true)

  images.setActiveDocument(contextA, join(vaultA, 'A.md'))
  images.setActiveDocument(contextB, join(vaultB, 'B.md'))

  const savedA = await invoke(IPC.saveImage, contextA, {
    data: new Uint8Array(pngBytes),
    extension: 'png',
  })
  expect(savedA).toMatchObject({ ok: true })
  if (!savedA || typeof savedA !== 'object' || !('relativePath' in savedA)) return
  expect(String(savedA.relativePath)).toMatch(/^assets\/[^/]+\.png$/)
  const fileA = join(vaultA, 'assets', String(savedA.relativePath).slice('assets/'.length))
  expect(readFileSync(fileA).equals(pngBytes)).toBe(true)
  expect(() => readFileSync(join(vaultB, 'assets', String(savedA.relativePath).slice('assets/'.length)))).toThrow()

  const source = join(tempDir('hypora-import-'), 'dragged.png')
  writeFileSync(source, pngBytes)
  const importedB = await invoke(IPC.importImage, contextB, { filePath: source })
  expect(importedB).toMatchObject({ ok: true })
  if (!importedB || typeof importedB !== 'object' || !('relativePath' in importedB)) return
  expect(String(importedB.relativePath)).toMatch(/^assets\/[^/]+\.png$/)
  const fileB = join(vaultB, 'assets', String(importedB.relativePath).slice('assets/'.length))
  expect(readFileSync(fileB).equals(pngBytes)).toBe(true)

  // 清空 A 的当前文档只影响 A，B 仍写入自己的 assets。
  await invoke(IPC.clearCurrentDocument, contextA)
  expect(contextA.activeDocumentPath).toBeNull()
  expect(contextB.activeDocumentPath).toBe(join(vaultB, 'B.md'))
  const clearedA = await invoke(IPC.saveImage, contextA, {
    data: new Uint8Array(pngBytes),
    extension: 'png',
  })
  expect(clearedA).toMatchObject({ ok: true })
  expect((clearedA as { relativePath: string }).relativePath).toMatch(/^pending-assets\//)
  const stillB = await invoke(IPC.saveImage, contextB, {
    data: new Uint8Array(pngBytes),
    extension: 'png',
  })
  expect((stillB as { relativePath: string }).relativePath).toMatch(/^assets\//)

  // noteDocumentRoot 更新 A 的当前文档目录到新位置。
  const subDir = join(vaultA, 'sub')
  images.noteDocumentRoot(contextA, join(subDir, 'A2.md'))
  expect(contextA.activeDocumentPath).toBe(join(subDir, 'A2.md'))
  const savedSub = await invoke(IPC.saveImage, contextA, {
    data: new Uint8Array(pngBytes),
    extension: 'png',
  })
  expect((savedSub as { relativePath: string }).relativePath).toMatch(/^assets\//)
  const subName = (savedSub as { relativePath: string }).relativePath.slice('assets/'.length)
  expect(readFileSync(join(subDir, 'assets', subName)).equals(pngBytes)).toBe(true)

  // 无窗口上下文的请求返回安全错误，不写入任何目录。
  expect(
    await electronState.handlers.get(IPC.saveImage)!({ sender: { id: 999 } }, {
      data: new Uint8Array(pngBytes),
      extension: 'png',
    }),
  ).toMatchObject({ ok: false })
})

test('媒体协议使用活跃窗口根目录并集，关闭窗口或清空后收回根目录并保持错误语义', async () => {
  const { images } = await setupImagesModule()
  const contextA = makeContext(1)
  const contextB = makeContext(2)
  electronState.contexts.set(contextA.id, contextA)
  electronState.contexts.set(contextB.id, contextB)

  const docDirA = tempDir('hypora-doc-a-')
  const docDirA2 = tempDir('hypora-doc-a2-')
  const docDirB = tempDir('hypora-doc-b-')
  const vaultA = tempDir('hypora-protocol-vault-a-')
  const vaultB = tempDir('hypora-protocol-vault-b-')
  const pngBytes = Buffer.from(PNG_BASE64, 'base64')
  mkdirSync(join(docDirA, 'assets'), { recursive: true })
  mkdirSync(join(docDirA2, 'assets'), { recursive: true })
  mkdirSync(join(docDirB, 'assets'), { recursive: true })
  mkdirSync(join(vaultA, 'assets'), { recursive: true })
  mkdirSync(join(vaultB, 'assets'), { recursive: true })
  writeFileSync(join(docDirA, 'note.txt'), 'doc-a', 'utf8')
  writeFileSync(join(docDirA, 'assets', 'a.png'), pngBytes)
  writeFileSync(join(docDirA2, 'note.txt'), 'doc-a2', 'utf8')
  writeFileSync(join(docDirA2, 'assets', 'union.png'), pngBytes)
  writeFileSync(join(docDirA2, 'assets', 'clip.mp4'), 'video', 'utf8')
  writeFileSync(join(docDirB, 'note.txt'), 'doc-b', 'utf8')
  writeFileSync(join(vaultA, 'secret.txt'), 'vault-a', 'utf8')
  writeFileSync(join(vaultB, 'secret.txt'), 'vault-b', 'utf8')

  images.setActiveDocument(contextA, join(docDirA, 'A.md'))
  images.setActiveDocument(contextB, join(docDirB, 'B.md'))
  images.noteVaultRoot(contextA, vaultA)
  images.noteVaultRoot(contextB, vaultB)

  expect(await fetchMediaStatus(mediaUrl(join(docDirA, 'note.txt')))).toBe(200)
  expect(await fetchMediaStatus(mediaUrl(join(docDirB, 'note.txt')))).toBe(200)
  expect(await fetchMediaStatus(mediaUrl(join(vaultA, 'secret.txt')))).toBe(200)
  expect(await fetchMediaStatus(mediaUrl(join(vaultB, 'secret.txt')))).toBe(200)
  expect(await fetchMediaStatus(mediaUrl(join(vaultA, 'assets', 'missing.png')))).toBe(404)

  // noteDocumentRoot 替换 A 的文档目录，旧目录不再作为根目录放行非媒体文件。
  images.noteDocumentRoot(contextA, join(docDirA2, 'A2.md'))
  expect(await fetchMediaStatus(mediaUrl(join(docDirA, 'note.txt')))).toBe(403)
  expect(await fetchMediaStatus(mediaUrl(join(docDirA2, 'note.txt')))).toBe(200)
  expect(await fetchMediaStatus(mediaUrl(join(docDirA2, 'assets', 'clip.mp4')))).toBe(200)

  // 根相对引用从全部活跃窗口的文档/文件夹目录中查找（B 的 base 找不到时回退到 A 的文档目录）。
  const unionRootUrl =
    'hypora-file://local-root/' +
    encodeURIComponent('assets/union.png') +
    '?base=' +
    encodeURIComponent(docDirB)
  expect(await fetchMediaStatus(unionRootUrl)).toBe(200)

  // 清空 B 的当前文档只收回 B 的文档目录，B 的文件夹目录仍有效。
  images.setActiveDocument(contextB, null)
  expect(await fetchMediaStatus(mediaUrl(join(docDirB, 'note.txt')))).toBe(403)
  expect(await fetchMediaStatus(mediaUrl(join(vaultB, 'secret.txt')))).toBe(200)

  // 关闭窗口 B：触发 disposer 后 B 的文件夹根目录立即失效，A 的根目录保持可用。
  for (const dispose of electronState.disposers.get(contextB.id) ?? []) dispose()
  expect(await fetchMediaStatus(mediaUrl(join(vaultB, 'secret.txt')))).toBe(403)
  expect(await fetchMediaStatus(mediaUrl(join(vaultA, 'secret.txt')))).toBe(200)
  expect(await fetchMediaStatus(mediaUrl(join(docDirA2, 'note.txt')))).toBe(200)

  // 根相对协议拒绝 ../ 穿越与非媒体扩展名。
  expect(
    await fetchMediaStatus('hypora-file://local-root/' + encodeURIComponent('../../Windows/win.png')),
  ).toBe(403)
  expect(
    await fetchMediaStatus('hypora-file://local-root/' + encodeURIComponent('secret.txt')),
  ).toBe(403)

  // 清空 A 的当前文档与文件夹根目录后，所有旧根目录（包括媒体扩展名）都被拒绝。
  await invoke(IPC.clearCurrentDocument, contextA)
  images.noteVaultRoot(contextA, null)
  expect(await fetchMediaStatus(mediaUrl(join(docDirA2, 'assets', 'union.png')))).toBe(403)
  expect(await fetchMediaStatus(mediaUrl(join(vaultA, 'secret.txt')))).toBe(403)
  expect(
    await fetchMediaStatus('hypora-file://local-root/' + encodeURIComponent('assets/union.png')),
  ).toBe(403)
})
