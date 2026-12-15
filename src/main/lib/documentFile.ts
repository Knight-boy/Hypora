import { readFile, writeFile } from 'node:fs/promises'
import type {
  LineEnding,
  ReadDocumentResult,
  TextEncoding,
  WriteDocumentResult,
} from '../../shared/ipc'
import { decodeDocument, detectLineEnding, encodeDocument } from './encoding'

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
): Promise<WriteDocumentResult> {
  try {
    await writeFile(filePath, encodeDocument(content, options.encoding, options.lineEnding))
    return { ok: true }
  } catch (err) {
    return { ok: false, code: 'io', message: errorMessage(err) }
  }
}
