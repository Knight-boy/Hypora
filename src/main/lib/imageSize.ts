export type ImageMime = 'png' | 'jpeg' | 'gif'

export type DecodedImage = { mime: ImageMime; data: Buffer; width: number; height: number }

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const DATA_URL = /^data:image\/(png|jpeg|gif);base64,([A-Za-z0-9+/]+=*)$/

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(data: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff
  for (let index = start; index < end; index += 1) {
    crc = CRC_TABLE[(crc ^ data[index]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function positive(width: number, height: number): { width: number; height: number } | null {
  return width > 0 && height > 0 ? { width, height } : null
}

function parsePng(data: Uint8Array): { width: number; height: number } | null {
  if (data.length < 8 + 12 + 13 + 12) return null
  for (let index = 0; index < PNG_SIGNATURE.length; index += 1) {
    if (data[index] !== PNG_SIGNATURE[index]) return null
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let offset = 8
  let size: { width: number; height: number } | null = null
  let sawIdat = false
  let sawIend = false
  while (offset + 12 <= data.length) {
    const length = view.getUint32(offset, false)
    const typeStart = offset + 4
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    const crcOffset = dataEnd
    if (dataEnd + 4 > data.length) return null
    if (crc32(data, typeStart, dataEnd) !== view.getUint32(crcOffset, false)) return null
    const type = String.fromCharCode(data[typeStart], data[typeStart + 1], data[typeStart + 2], data[typeStart + 3])
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13) return null
      size = positive(view.getUint32(dataStart, false), view.getUint32(dataStart + 4, false))
      if (!size) return null
    } else if (type === 'IDAT') {
      sawIdat = true
    } else if (type === 'IEND') {
      if (length !== 0) return null
      sawIend = true
      offset = dataEnd + 4
      break
    }
    offset = dataEnd + 4
  }
  if (!sawIdat || !sawIend || offset !== data.length) return null
  return size
}

function parseGif(data: Uint8Array): { width: number; height: number } | null {
  if (data.length < 14) return null
  const signature = Buffer.from(data.subarray(0, 6)).toString('latin1')
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return null
  if (data[data.length - 1] !== 0x3b) return null
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  return positive(view.getUint16(6, true), view.getUint16(8, true))
}

function parseJpeg(data: Uint8Array): { width: number; height: number } | null {
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return null
  let offset = 2
  let size: { width: number; height: number } | null = null
  let sofEnd = 0
  while (offset < data.length) {
    if (data[offset] !== 0xff) return null
    while (offset < data.length && data[offset] === 0xff) offset += 1
    if (offset >= data.length) return null
    const marker = data[offset]
    offset += 1
    if (marker === 0xd9) break
    if (marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 1 >= data.length) return null
    const length = (data[offset] << 8) | data[offset + 1]
    if (length < 2 || offset + length > data.length) return null
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 7) return null
      const height = (data[offset + 3] << 8) | data[offset + 4]
      const width = (data[offset + 5] << 8) | data[offset + 6]
      size = positive(width, height)
      if (!size) return null
      sofEnd = offset + length
    }
    offset += length
  }
  if (!size) return null
  for (let index = data.length - 2; index >= sofEnd; index -= 1) {
    if (data[index] === 0xff && data[index + 1] === 0xd9) return size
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
