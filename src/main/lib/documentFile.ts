import { randomUUID } from 'node:crypto'
import { open, readFile, unlink } from 'node:fs/promises'
import type {
  DocumentSnapshot,
  LineEnding,
  ReadDocumentResult,
  TextEncoding,
  WriteDocumentResult,
} from '../../shared/ipc'
import { decodeDocument, detectLineEnding, encodeDocument } from './encoding'
import { renameWithRetry } from './renameWithRetry'

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function isNotFound(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | null)?.code === 'ENOENT'
}

export async function readDocumentFile(filePath: string): Promise<ReadDocumentResult> {
  let buf: Buffer
  try {
    buf = await readFile(filePath)
  } catch (err) {
    if (isNotFound(err)) {
      return { ok: false, code: 'not-found', message: `文件不存在: ${filePath}` }
    }
    return { ok: false, code: 'io', message: errorMessage(err) }
  }

  const decoded = decodeDocument(buf)
  if (!decoded) {
    return { ok: false, code: 'not-utf8', message: `文件不是合法的 UTF-8 编码: ${filePath}` }
  }

  return {
    ok: true,
    content: decoded.text,
    encoding: decoded.encoding,
    lineEnding: detectLineEnding(buf.toString('utf8')),
  }
}

export async function writeDocumentFile(
  filePath: string,
  content: string,
  options: { encoding: TextEncoding; lineEnding: LineEnding },
  expectedContent?: string,
  onBeforeReplace?: (previous: DocumentSnapshot) => Promise<void>,
): Promise<WriteDocumentResult> {
  let previous: DocumentSnapshot | null = null
  if (expectedContent !== undefined || onBeforeReplace !== undefined) {
    const current = await readDocumentFile(filePath)
    if (current.ok) {
      previous = { content: current.content, encoding: current.encoding, lineEnding: current.lineEnding }
      if (expectedContent !== undefined && current.content !== expectedContent) {
        return {
          ok: false,
          code: 'conflict',
          message: '文件已在外部修改，已取消保存',
          disk: previous,
        }
      }
    } else if (current.code !== 'not-found' && expectedContent !== undefined) {
      return {
        ok: false,
        code: 'conflict',
        message: `无法确认磁盘内容，已取消保存：${current.message}`,
        disk: null,
      }
    }
  }

  const data = encodeDocument(content, options.encoding, options.lineEnding)
  const tempPath = `${filePath}.hypora-tmp-${randomUUID()}`
  try {
    const handle = await open(tempPath, 'wx')
    try {
      await handle.writeFile(data)
      await handle.sync()
    } finally {
      await handle.close()
    }
    if (previous !== null && onBeforeReplace !== undefined) {
      // 备份是尽力而为：失败只记录日志，不阻塞保存。
      try {
        await onBeforeReplace(previous)
      } catch (error) {
        console.error('[Hypora] 备份旧版本失败', error)
      }
    }
    await renameWithRetry(tempPath, filePath)
    return { ok: true, content }
  } catch (err) {
    try {
      await unlink(tempPath)
    } catch {
      // 临时文件可能尚未创建或已被清理。
    }
    return { ok: false, code: 'io', message: errorMessage(err) }
  }
}
