import { expect, test } from 'vitest'
import { decodeImageDataUrl, parseImageSize } from '../../src/main/lib/imageSize'

function pngHeader(width: number, height: number): Buffer {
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

test('解析 PNG / GIF / JPEG 尺寸', () => {
  expect(parseImageSize(pngHeader(16, 20), 'png')).toEqual({ width: 16, height: 20 })
  const gif = Buffer.from('GIF89a\x10\x00\x20\x00', 'latin1')
  expect(parseImageSize(gif, 'gif')).toEqual({ width: 16, height: 32 })
  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x20, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9,
  ])
  expect(parseImageSize(jpeg, 'jpeg')).toEqual({ width: 16, height: 32 })
  expect(parseImageSize(Buffer.from('bad'), 'png')).toBeNull()
  expect(parseImageSize(pngHeader(0, 20), 'png')).toBeNull()
})

test('decodeImageDataUrl 只接受 png/jpeg/gif 的 base64 data URL', () => {
  const dataUrl = `data:image/png;base64,${pngHeader(8, 9).toString('base64')}`
  expect(decodeImageDataUrl(dataUrl)).toMatchObject({ mime: 'png', width: 8, height: 9 })
  expect(decodeImageDataUrl('https://example.com/a.png')).toBeNull()
  expect(decodeImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
  expect(decodeImageDataUrl('data:image/png;base64,AAAA')).toBeNull()
})
