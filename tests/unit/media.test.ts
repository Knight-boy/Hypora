import { expect, test } from 'vitest'
import { mediaMimeType, normalizeMediaExtension } from '../../src/shared/images'

test('媒体扩展名同时接受图片与视频音频，其他扩展名拒绝', () => {
  expect(normalizeMediaExtension('png')).toBe('png')
  expect(normalizeMediaExtension('.JPG')).toBe('jpg')
  expect(normalizeMediaExtension('mp4')).toBe('mp4')
  expect(normalizeMediaExtension('WEBM')).toBe('webm')
  expect(normalizeMediaExtension('mp3')).toBe('mp3')
  expect(normalizeMediaExtension('ini')).toBeNull()
  expect(normalizeMediaExtension('')).toBeNull()
})

test('mediaMimeType 返回正确的图片与视频音频类型', () => {
  expect(mediaMimeType('png')).toBe('image/png')
  expect(mediaMimeType('mp4')).toBe('video/mp4')
  expect(mediaMimeType('m4v')).toBe('video/mp4')
  expect(mediaMimeType('webm')).toBe('video/webm')
  expect(mediaMimeType('mov')).toBe('video/quicktime')
  expect(mediaMimeType('mp3')).toBe('audio/mpeg')
  expect(mediaMimeType('wav')).toBe('audio/wav')
  expect(mediaMimeType('ini')).toBe('application/octet-stream')
})
