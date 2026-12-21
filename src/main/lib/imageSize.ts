export type ImageMime = 'png' | 'jpeg' | 'gif'

export type DecodedImage = { mime: ImageMime; data: Buffer; width: number; height: number }

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const DATA_URL = /^data:image\/(png|jpeg|gif);base64,([A-Za-z0-9+/]+=*)$/

function positive(width: number, height: number): { width: number; height: number } | null {
  return width > 0 && height > 0 ? { width, height } : null
}

function parsePng(data: Uint8Array): { width: number; height: number } | null {
  if (data.length < 24) return null
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (data[index] !== PNG_SIGNATURE[index]) return null
  }
  if (data[12] !== 0x49 || data[13] !== 0x48 || data[14] !== 0x44 || data[15] !== 0x52) return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  return positive(view.getUint32(16, false), view.getUint32(20, false))
}

function parseGif(data: Uint8Array): { width: number; height: number } | null {
  if (data.length < 10) return null
  const signature = Buffer.from(data.subarray(0, 6)).toString('latin1')
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  return positive(view.getUint16(6, true), view.getUint16(8, true))
}

function parseJpeg(data: Uint8Array): { width: number; height: number } | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null
  let offset = 2
  while (offset < data.length) {
    if (data[offset] !== 0xff) return null
    while (offset < data.length && data[offset] === 0xff) offset += 1
    if (offset >= data.length) return null
    const marker = data[offset]
    offset += 1
    if (marker === 0xd9 || marker === 0xda) return null
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 1 >= data.length) return null
    const length = (data[offset] << 8) | data[offset + 1]
    if (length < 2 || offset + length > data.length) return null
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 7) return null
      const height = (data[offset + 3] << 8) | data[offset + 4]
      const width = (data[offset + 5] << 8) | data[offset + 6]
      return positive(width, height)
    }
    offset += length
  }
  return null
}

export function parseImageSize(
  data: Uint8Array,
  mime: ImageMime,
): { width: number; height: number } | null {
  if (mime === 'png') return parsePng(data)
  if (mime === 'gif') return parseGif(data)
  if (mime === 'jpeg') return parseJpeg(data)
  return null
}

export function decodeImageDataUrl(dataUrl: string): DecodedImage | null {
  if (typeof dataUrl !== 'string' || dataUrl.length > 30_000_000) return null
  const match = DATA_URL.exec(dataUrl)
  if (!match) return null
  const mime = match[1] as ImageMime
  const data = Buffer.from(match[2], 'base64')
  if (data.length === 0) return null
  const size = parseImageSize(data, mime)
  if (!size) return null
  return { mime, data, width: size.width, height: size.height }
}
