import { dirname, extname, isAbsolute, relative, resolve } from 'node:path'
import { normalizeMediaExtension, normalizeRootRelativeImagePath } from '../../shared/images'

export type WindowMediaRoots = {
  documentDirectory: string | null
  vaultDirectory: string | null
}

export type MediaRootView = {
  documentDirectories: readonly string[]
  vaultDirectories: readonly string[]
  pendingDirectory: string | null
}

// 按窗口记录当前文档目录与文件夹目录，协议读取时取所有存活窗口根目录的并集。
export class MediaRootRegistry {
  private readonly windows = new Map<number, WindowMediaRoots>()

  setDocumentDirectory(windowId: number, directory: string | null): void {
    this.entry(windowId).documentDirectory = directory === null ? null : resolve(directory)
  }

  setVaultDirectory(windowId: number, directory: string | null): void {
    this.entry(windowId).vaultDirectory = directory === null ? null : resolve(directory)
  }

  removeWindow(windowId: number): void {
    this.windows.delete(windowId)
  }

  documentDirectory(windowId: number): string | null {
    return this.windows.get(windowId)?.documentDirectory ?? null
  }

  vaultDirectory(windowId: number): string | null {
    return this.windows.get(windowId)?.vaultDirectory ?? null
  }

  view(pendingDirectory: string | null): MediaRootView {
    const documentDirectories: string[] = []
    const vaultDirectories: string[] = []
    for (const roots of this.windows.values()) {
      if (roots.documentDirectory !== null) documentDirectories.push(roots.documentDirectory)
      if (roots.vaultDirectory !== null) vaultDirectories.push(roots.vaultDirectory)
    }
    return {
      documentDirectories,
      vaultDirectories,
      pendingDirectory: pendingDirectory === null ? null : resolve(pendingDirectory),
    }
  }

  private entry(windowId: number): WindowMediaRoots {
    const existing = this.windows.get(windowId)
    if (existing !== undefined) return existing
    const created: WindowMediaRoots = { documentDirectory: null, vaultDirectory: null }
    this.windows.set(windowId, created)
    return created
  }
}

export function isWithinRoot(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function hasDocumentOrVaultRoots(view: MediaRootView): boolean {
  return view.documentDirectories.length > 0 || view.vaultDirectories.length > 0
}

export function isAllowedMediaPath(candidate: string, view: MediaRootView): boolean {
  const resolved = resolve(candidate)
  const roots: Array<string | null> = [
    ...view.documentDirectories,
    ...view.vaultDirectories,
    view.pendingDirectory,
  ]
  if (roots.some((root) => root !== null && isWithinRoot(root, resolved))) return true
  // 文档中的相对路径可以用 ../ 指向文档目录之外；只放行图片/音视频扩展名，避免把协议变成任意文件读取接口。
  return view.documentDirectories.length > 0 && normalizeMediaExtension(extname(resolved)) !== null
}

// 根相对路径与相对路径回退必须同时通过目录穿越校验与媒体扩展名白名单。
export function normalizeAllowedMediaRelativePath(input: string): string | null {
  const relativePath = normalizeRootRelativeImagePath(input)
  if (relativePath === null) return null
  return normalizeMediaExtension(extname(relativePath)) === null ? null : relativePath
}

// 根相对引用从 base 与所有活跃窗口的文档/文件夹目录逐级向上查找，兼容博客等仓库根目录存放 assets 的结构。
export function mediaRootCandidates(base: string | null, view: MediaRootView): string[] {
  const roots: string[] = []
  const addChain = (start: string | null): void => {
    if (start === null || start === '') return
    let current = resolve(start)
    while (true) {
      const key = current.toLowerCase()
      if (!roots.some((root) => root.toLowerCase() === key)) roots.push(current)
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  addChain(base)
  for (const directory of view.documentDirectories) addChain(directory)
  for (const directory of view.vaultDirectories) addChain(directory)
  return roots
}
