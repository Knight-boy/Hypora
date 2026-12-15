import { TextDecoder } from 'node:util'
import type { LineEnding, TextEncoding } from '../../shared/ipc'

const UTF8_BOM = [0xef, 0xbb, 0xbf]
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

function hasUtf8Bom(buf: Buffer): boolean {
  return buf.length >= 3 && UTF8_BOM.every((byte, i) => buf[i] === byte)
}

export function decodeDocument(buf: Buffer): { text: string; encoding: TextEncoding } | null {
  const encoding: TextEncoding = hasUtf8Bom(buf) ? 'utf8-bom' : 'utf8'
  const body = encoding === 'utf8-bom' ? buf.subarray(UTF8_BOM.length) : buf

  let text: string
  try {
    text = utf8Decoder.decode(body)
  } catch {
    return null
  }

  return { text: text.replace(/\r\n/g, '\n'), encoding }
}

export function encodeDocument(text: string, encoding: TextEncoding, lineEnding: LineEnding): Buffer {
  const normalized = text.replace(/\r\n/g, '\n')
  const body = lineEnding === 'crlf' ? normalized.replace(/\n/g, '\r\n') : normalized
  const content = Buffer.from(body, 'utf8')

  if (encoding === 'utf8-bom') {
    return Buffer.concat([Buffer.from(UTF8_BOM), content])
  }
  return content
}

export function detectLineEnding(text: string): LineEnding {
  return text.includes('\r\n') ? 'crlf' : 'lf'
}
