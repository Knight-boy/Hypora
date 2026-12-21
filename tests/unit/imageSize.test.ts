import { expect, test } from 'vitest'
import { decodeImageDataUrl, parseImageSize } from '../../src/main/lib/imageSize'
import { makePng } from '../helpers/png'

test('解析 PNG / GIF / JPEG 尺寸并拒绝截断或损坏的图片', () => {
  expect(parseImageSize(makePng(16, 20), 'png')).toEqual({ width: 16, height: 20 })
  const truncatedPng = makePng(16, 20).subarray(0, 33)
  expect(parseImageSize(truncatedPng, 'png')).toBeNull()
  const corruptPng = makePng(16, 20)
  corruptPng[corruptPng.length - 1] ^= 0xff
  expect(parseImageSize(corruptPng, 'png')).toBeNull()

  const gif = Buffer.from('GIF89a\x10\x00\x20\x00\x00\x00\x00\x3b', 'latin1')
  expect(parseImageSize(gif, 'gif')).toEqual({ width: 16, height: 32 })
  expect(parseImageSize(gif.subarray(0, gif.length - 1), 'gif')).toBeNull()

  const jpeg = Buffer.from([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x20, 0x00, 0x10, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9,
  ])
  expect(parseImageSize(jpeg, 'jpeg')).toEqual({ width: 16, height: 32 })
  expect(parseImageSize(jpeg.subarray(0, jpeg.length - 2), 'jpeg')).toBeNull()

  expect(parseImageSize(Buffer.from('bad'), 'png')).toBeNull()
  expect(parseImageSize(makePng(0, 20), 'png')).toBeNull()
})

test('decodeImageDataUrl 只接受完整且有效的 png/jpeg/gif base64 data URL', () => {
  const png = makePng(8, 9)
  const dataUrl = `data:image/png;base64,${png.toString('base64')}`
  expect(decodeImageDataUrl(dataUrl)).toMatchObject({ mime: 'png', width: 8, height: 9 })
  const truncated = `data:image/png;base64,${png.subarray(0, 33).toString('base64')}`
  expect(decodeImageDataUrl(truncated)).toBeNull()
  expect(decodeImageDataUrl('https://example.com/a.png')).toBeNull()
  expect(decodeImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBeNull()
  expect(decodeImageDataUrl('data:image/png;base64,AAAA')).toBeNull()
})
